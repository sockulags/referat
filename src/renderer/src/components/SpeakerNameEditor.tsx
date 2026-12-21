import { useLayoutEffect, useRef, useState, type JSX } from 'react'
import type { SpeakerChoices } from '../../../shared/speakerNames'
import { strings } from '../strings'
import { Button } from './ui/Button'
import { Input } from './ui/Field'
import { cn } from './ui/cn'

interface Props {
  label: string
  choices?: SpeakerChoices
  savesVoice: boolean
  onCancel: () => void
  onConfirm: (name: string) => Promise<void>
}

/** Keep an unconfirmed candidate here, never in the transcript or its revision. */
export function SpeakerNameEditor({
  label,
  choices,
  savesVoice,
  onCancel,
  onConfirm
}: Props): JSX.Element {
  const t = strings.meeting
  const form = useRef<HTMLFormElement>(null)
  const [draft, setDraft] = useState<string>()
  const [picked, setPicked] = useState<string>()
  // A late invitation cannot replace typed input. Removing it also clears
  // a pending choice made from its roster.
  const selected = picked && choices?.names.includes(picked) ? picked : undefined
  const value = draft ?? selected ?? (choices ? (choices.voice ?? '') : label)
  const filter = draft?.trim().toLocaleLowerCase('sv') ?? ''
  const [busy, setBusy] = useState(false)
  const names = choices?.names.filter((name) => name.toLocaleLowerCase('sv').includes(filter)) ?? []
  useLayoutEffect(() => {
    // The sticky player at the bottom must not hide the choices.
    form.current?.scrollIntoView({ block: 'nearest' })
  }, [names.length])
  const valid = !!value.trim() && value.trim() !== label
  const submit = async (): Promise<void> => {
    if (!valid || busy) return
    setBusy(true)
    try {
      await onConfirm(value.trim())
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      ref={form}
      aria-label={t.speakerEditor(label)}
      className="mt-3 scroll-mb-28 space-y-3 rounded-xl bg-surface-2 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) {
          e.preventDefault()
          onCancel()
        }
      }}
    >
      <div className="flex flex-wrap gap-2 items-center">
        <div className="min-w-0 flex-[1_1_11rem]">
          <Input
            autoFocus
            autoComplete="off"
            disabled={busy}
            aria-label={t.speakerEditor(label)}
            placeholder={t.speakerNamePlaceholder}
            value={value}
            onChange={(e) => {
              setDraft(e.target.value)
              setPicked(undefined)
            }}
          />
        </div>
        <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!valid}>
          {t.confirmSpeaker}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          {strings.common.cancel}
        </Button>
      </div>
      {choices?.voice && (
        <p className="text-xs text-fg-muted wrap-anywhere">
          {t.speakerVoiceMatch(choices.voice, choices.invitedVoice)}
        </p>
      )}
      {choices && (choices.names.length > 0 || choices.ambiguous) && (
        <div role="group" aria-label={strings.calendar.participants} className="space-y-2">
          <p className="text-xs text-fg-muted">{t.speakerInvitees}</p>
          {names.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1 -mx-1">
              {names.map((name) => (
                <button
                  key={name}
                  type="button"
                  disabled={busy}
                  aria-pressed={name === value}
                  onClick={() => {
                    setPicked(name)
                    setDraft(undefined)
                  }}
                  className={cn(
                    'rounded-full border px-3 py-1 text-[13px] wrap-anywhere text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                    name === value
                      ? 'border-accent bg-accent text-accent-fg'
                      : 'border-border bg-surface hover:border-accent'
                  )}
                >
                  {name}
                </button>
              ))}
            </div>
          ) : filter && choices.names.length > 0 ? (
            <p className="text-xs text-fg-muted">{t.speakerNoMatch}</p>
          ) : null}
          {choices.ambiguous && <p className="text-xs text-fg-muted">{t.ambiguousSpeakers}</p>}
        </div>
      )}
      <p className="text-xs text-fg-muted leading-relaxed">
        {t.speakerConfirmation} {savesVoice && t.speakerVoiceSaved}
      </p>
    </form>
  )
}
