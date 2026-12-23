import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type JSX
} from 'react'
import { NOTE_LIMIT } from '../../../shared/recordingNotes'
import { formatDuration } from '../format'
import { strings } from '../strings'
import { useApp } from '../store'
import { IconBookmark, IconPencil, IconX } from './icons'
import { Button, IconButton } from './ui/Button'
import { Input } from './ui/Field'

const copy = strings.notes

export function NoteCapture({
  ref,
  disabled,
  now,
  save
}: {
  ref: Ref<{ flush: () => Promise<void> }>
  disabled: boolean
  now: () => number
  save: (atSec: number, text: string) => Promise<void>
}): JSX.Element {
  const [draft, setDraft] = useState<{ atSec: number; text: string }>()
  const [status, setStatus] = useState({ count: 0, time: 0 })
  const [busy, setBusy] = useState(false)
  const pending = useRef<Promise<void> | null>(null)
  const toast = useApp((s) => s.toast)
  const start = (): void => {
    if (!draft) setDraft({ atSec: now(), text: '' })
  }
  // Take the time when the writer opens the field, before they start typing.
  // Wait for pending IPC on stop, including an automatic calendar stop.
  const submit = (item: { atSec: number; text: string }): Promise<void> => {
    if (pending.current) return pending.current
    setBusy(true)
    const result = save(item.atSec, item.text)
      .then(() => {
        setStatus((prev) => ({ count: prev.count + 1, time: item.atSec }))
        if (item.text) setDraft(undefined)
      })
      .catch(() => toast(copy.fallback, 'error'))
      .finally(() => {
        pending.current = null
        setBusy(false)
      })
    pending.current = result
    return result
  }
  const bookmark = (): void => {
    void submit({ atSec: now(), text: '' })
  }
  useImperativeHandle(ref, () => ({
    flush: async () => {
      if (pending.current) await pending.current
      else if (draft?.text.trim()) await submit(draft)
    }
  }))
  const shortcut = useEffectEvent((event: KeyboardEvent): void => {
    if (
      disabled ||
      busy ||
      draft ||
      event.isComposing ||
      event.defaultPrevented ||
      !event.ctrlKey ||
      event.shiftKey ||
      event.metaKey ||
      event.altKey ||
      document.querySelector('[role="dialog"]')
    )
      return
    const key = event.key.toLowerCase()
    if (key !== 'b' && key !== 'n') return
    event.preventDefault()
    if (event.repeat) return
    if (key === 'b') bookmark()
    else start()
  })
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => shortcut(event)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  return (
    <section aria-label={copy.private} className="w-full my-4">
      {draft ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!disabled && draft.text.trim()) void submit(draft)
          }}
        >
          <span className="tabular-nums text-sm text-fg-muted">{formatDuration(draft.atSec)}</span>
          <div className="flex-1 min-w-0">
            <Input
              autoFocus
              aria-label={copy.input}
              placeholder={copy.placeholder}
              value={draft.text}
              maxLength={NOTE_LIMIT}
              disabled={busy || disabled}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setDraft(undefined)
              }}
            />
          </div>
          <Button type="submit" size="sm" disabled={busy || disabled || !draft.text.trim()}>
            {strings.common.save}
          </Button>
          <IconButton
            type="button"
            label={strings.common.cancel}
            disabled={busy || disabled}
            onClick={() => setDraft(undefined)}
          >
            <IconX size={16} />
          </IconButton>
        </form>
      ) : (
        <div className="flex justify-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            aria-keyshortcuts="Control+b"
            disabled={busy || disabled}
            iconLeft={<IconBookmark size={16} />}
            onClick={bookmark}
          >
            {copy.mark}
            <kbd className="font-sans text-xs text-fg-muted">Ctrl+B</kbd>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-keyshortcuts="Control+n"
            disabled={busy || disabled}
            iconLeft={<IconPencil size={16} />}
            onClick={start}
          >
            {copy.write}
            <kbd className="font-sans text-xs text-fg-muted">Ctrl+N</kbd>
          </Button>
        </div>
      )}
      <p role="status" className="mt-1 text-xs text-fg-muted">
        {draft || !status.count
          ? copy.private
          : copy.saved(status.count, formatDuration(status.time))}
      </p>
    </section>
  )
}
