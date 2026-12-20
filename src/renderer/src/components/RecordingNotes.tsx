import { useState, useMemo, type JSX } from 'react'
import {
  canPlayNote,
  nearbySpeech,
  noteExcerpt,
  type RecordingNote
} from '../../../shared/recordingNotes'
import type { MeetingDetail, TranscriptSegment } from '../../../shared/types'
import { formatDuration } from '../format'
import { strings } from '../strings'
import { useApp } from '../store'
import { Button, IconButton } from './ui/Button'
import { Card } from './ui/Card'
import { ConfirmModal } from './ui/ConfirmModal'
import { IconBookmark, IconPlay, IconTrash } from './icons'

const copy = strings.notes

function Excerpt({
  meeting,
  segment
}: {
  meeting: MeetingDetail
  segment: TranscriptSegment
}): JSX.Element {
  const speaker =
    segment.speaker && (meeting.transcript?.speakers?.[segment.speaker] || segment.speaker)
  return (
    <blockquote className="min-w-0 flex-1 border-l-2 border-accent pl-3 text-sm leading-relaxed break-words">
      <p className="mb-1 text-xs text-fg-muted">
        {formatDuration(segment.startSec)} · {speaker || strings.evidence.unknown}
      </p>
      {segment.text}
    </blockquote>
  )
}

interface NoteProps {
  meeting: MeetingDetail
  notes: RecordingNote[]
}

export function RecordingNotes({
  meeting,
  notes,
  onChanged,
  onPlayFrom
}: NoteProps & {
  onChanged: (next: RecordingNote[]) => void
  onPlayFrom?: (sec: number) => void
}): JSX.Element {
  const [choosing, setChoosing] = useState<string>()
  const [deleting, setDeleting] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const excerpts = useMemo(() => notes.map((note) => noteExcerpt(meeting, note)), [meeting, notes])
  const nearby = useMemo(() => {
    const note = notes.find((n) => n.id === choosing)
    return note ? nearbySpeech(meeting.transcript, note.atSec) : []
  }, [meeting.transcript, notes, choosing])
  const toast = useApp((s) => s.toast)
  const play = async (note: RecordingNote): Promise<void> => {
    const latest = await window.api.getMeeting(meeting.id).catch(() => null)
    if (!latest || !canPlayNote(latest, note) || latest.audioSegments !== meeting.audioSegments) {
      setUnavailable(true)
      return
    }
    onPlayFrom?.(note.atSec)
  }
  const update = async (noteId: string, segmentId: string | null): Promise<void> => {
    setBusy(true)
    try {
      const changed = await window.api.setNoteExcerpt(
        meeting.id,
        noteId,
        segmentId,
        meeting.transcriptRevision
      )
      onChanged(notes.map((n) => (n.id === noteId ? changed : n)))
      setChoosing(undefined)
    } catch {
      toast(copy.editError, 'error')
    } finally {
      setBusy(false)
    }
  }
  const remove = async (): Promise<void> => {
    if (!deleting || busy) return
    setBusy(true)
    try {
      await window.api.deleteRecordingNote(meeting.id, deleting)
      onChanged(notes.filter((n) => n.id !== deleting))
    } catch {
      toast(copy.editError, 'error')
    } finally {
      setBusy(false)
      setDeleting(undefined)
    }
  }
  const noAudio = unavailable || !onPlayFrom || !notes.some((n) => canPlayNote(meeting, n))
  return (
    <section aria-label={copy.private} className="pt-4 space-y-3">
      <p className="text-sm text-fg-muted">{copy.privacy}</p>
      {noAudio && <p className="text-sm text-fg-muted">{copy.unavailable}</p>}
      {notes.map((note, i) => {
        const time = formatDuration(note.atSec)
        const excerpt = excerpts[i]
        const open = choosing === note.id
        const playable = !noAudio && canPlayNote(meeting, note)

        return (
          <Card key={note.id} className="p-4 space-y-3">
            <div className="flex items-center gap-3">
              {playable ? (
                <Button
                  size="sm"
                  aria-label={strings.meeting.playFrom(time)}
                  iconLeft={<IconPlay size={14} />}
                  onClick={() => play(note)}
                >
                  {time}
                </Button>
              ) : (
                <span className="text-sm tabular-nums text-fg-muted">{time}</span>
              )}
              <div className="min-w-0 flex-1 break-words text-sm text-fg">
                {note.text ? (
                  <p>{note.text}</p>
                ) : (
                  <span className="inline-flex items-center gap-2 text-fg-muted">
                    <IconBookmark size={15} />
                    {copy.mark}
                  </span>
                )}
                {!noAudio && !playable && (
                  <p className="text-xs text-fg-muted">{copy.unavailable}</p>
                )}
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={open}
                disabled={busy}
                onClick={() => setChoosing(open ? undefined : note.id)}
              >
                {open ? strings.common.cancel : note.excerpt ? copy.change : copy.context}
              </Button>
              <IconButton label={copy.delete} disabled={busy} onClick={() => setDeleting(note.id)}>
                <IconTrash size={16} />
              </IconButton>
            </div>
            {excerpt ? (
              <Excerpt meeting={meeting} segment={excerpt} />
            ) : (
              note.excerpt && <p className="text-sm text-warning">{copy.stale}</p>
            )}
            {note.excerpt && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => update(note.id, null)}
              >
                {copy.remove}
              </Button>
            )}
            {open && (
              <div className="bg-surface-2 rounded-xl p-4 space-y-4">
                <p className="text-sm text-fg-muted">{nearby.length ? copy.nearby : copy.empty}</p>
                {nearby.map((s) => (
                  <div key={s.id} className="flex items-center gap-3">
                    <Excerpt meeting={meeting} segment={s} />
                    <Button
                      size="sm"
                      disabled={busy || s.id === excerpt?.id}
                      onClick={() => update(note.id, s.id!)}
                    >
                      {s.id === excerpt?.id ? copy.selected : copy.choose}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )
      })}
      <ConfirmModal
        open={!!deleting}
        onClose={() => setDeleting(undefined)}
        onConfirm={remove}
        title={copy.delete}
        confirmLabel={strings.common.delete}
      >
        {copy.confirmDelete}
      </ConfirmModal>
    </section>
  )
}

/** Only an explicit click copies the displayed original or quote into a
 * public draft. Never pass the note object or private file to a provider. */
export function InsertNote({
  meeting,
  notes,
  onInsert
}: NoteProps & {
  onInsert: (text: string, segmentId?: string) => void
}): JSX.Element | null {
  const [open, setOpen] = useState(false)
  const available = notes.filter((note) => note.text || note.excerpt)
  if (!available.length) return null
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-fg-muted">{copy.insert}</summary>
      <p className="my-2 text-xs text-fg-muted">{copy.insertHint}</p>
      {open &&
        available.map((note) => {
          const segment = noteExcerpt(meeting, note)
          return (
            <div key={note.id} className="border-t border-border py-3 space-y-2">
              <span className="text-xs text-fg-muted">{formatDuration(note.atSec)}</span>
              {note.text && (
                <div className="flex items-center gap-3">
                  <p className="break-words flex-1 min-w-0">{note.text}</p>
                  <Button size="sm" onClick={() => onInsert('- ' + note.text)}>
                    {copy.insertText}
                  </Button>
                </div>
              )}
              {segment ? (
                <div className="flex items-center gap-3">
                  <Excerpt meeting={meeting} segment={segment} />
                  <Button size="sm" onClick={() => onInsert('> ' + segment.text, segment.id)}>
                    {copy.insertExcerpt}
                  </Button>
                </div>
              ) : (
                note.excerpt && <p className="text-xs text-warning">{copy.stale}</p>
              )}
            </div>
          )
        })}
    </details>
  )
}
