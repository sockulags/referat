import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { z } from 'zod'
import { nearbySpeech, NOTE_LIMIT, type RecordingNote } from '../shared/recordingNotes'
import { revision } from './evidence'
import { writeJsonAtomic } from './jsonFile'
import { activeRecordingIds, readTranscript, recordingNotesPath } from './storage'

const schema = z
  .array(
    z.object({
      id: z.string().min(1),
      atSec: z.number().finite().nonnegative(),
      text: z.string().max(NOTE_LIMIT),
      excerpt: z.object({ segmentId: z.string().min(1), revision: z.string().min(1) }).optional()
    })
  )
  .refine((notes) => new Set(notes.map((note) => note.id)).size === notes.length)

/** Read separately from meeting details. A damaged file must never be treated
 * as an empty list when adding a bookmark, or copied into diagnostics. */
export function listRecordingNotes(id: string): RecordingNote[] {
  const path = recordingNotesPath(id)
  if (!existsSync(path)) return []
  try {
    return schema.parse(JSON.parse(readFileSync(path, 'utf8')))
  } catch {
    throw new Error('Anteckningarna kunde inte läsas.')
  }
}

export function addRecordingNote(id: string, atSec: number, text: string): RecordingNote {
  if (
    !activeRecordingIds().includes(id) ||
    !Number.isFinite(atSec) ||
    atSec < 0 ||
    typeof text !== 'string' ||
    text.length > NOTE_LIMIT
  )
    throw new Error('Anteckningen kunde inte sparas.')
  const note: RecordingNote = { id: randomUUID(), atSec, text }
  const notes = [...listRecordingNotes(id), note].sort((a, b) => a.atSec - b.atSec)
  writeJsonAtomic(recordingNotesPath(id), notes)
  return note
}

/** Only store an address. Never copy the transcript into the private file
 * or let a stale view attach the wrong turn to an original note. */
export function setNoteExcerpt(
  id: string,
  noteId: string,
  segmentId: string | null,
  expectedRevision: string | undefined
): RecordingNote {
  const notes = listRecordingNotes(id)
  const note = notes.find((n) => n.id === noteId)
  if (!note) throw new Error('Anteckningen finns inte längre.')
  if (segmentId === null) delete note.excerpt
  else {
    const transcript = readTranscript(id)
    if (
      !transcript ||
      !expectedRevision ||
      revision(transcript) !== expectedRevision ||
      !nearbySpeech(transcript, note.atSec).some((s) => s.id === segmentId)
    )
      throw new Error('Underlaget har ändrats.')
    note.excerpt = { segmentId, revision: expectedRevision }
  }
  writeJsonAtomic(recordingNotesPath(id), notes)
  return note
}

export function deleteRecordingNote(id: string, noteId: string): void {
  const notes = listRecordingNotes(id)
  const kept = notes.filter((n) => n.id !== noteId)
  if (kept.length === notes.length) return
  if (kept.length) writeJsonAtomic(recordingNotesPath(id), kept)
  else rmSync(recordingNotesPath(id))
}
