import { validStarts } from './recordingTime'
import type { MeetingDetail, Transcript, TranscriptSegment } from './types'

export const NOTE_LIMIT = 500

/** No text here is part of the transcript, summary or public meeting metadata. */
export interface RecordingNote {
  id: string
  atSec: number
  /** Empty for a bookmark. Immutable, even when adding context. */
  text: string
  excerpt?: { segmentId: string; revision: string }
}

/** Keep only short, timed turns within 20 seconds of the mark. A full
 * recording returned as one untimed paragraph provides no local context. */
export function nearbySpeech(
  transcript: Transcript | undefined,
  atSec: number
): TranscriptSegment[] {
  const distance = (s: TranscriptSegment): number =>
    Math.max(0, s.startSec - atSec, atSec - s.endSec)
  return (transcript?.segments ?? [])
    .filter(
      (s) =>
        s.id &&
        s.timed &&
        s.text.trim() &&
        Number.isFinite(s.startSec) &&
        s.startSec >= 0 &&
        Number.isFinite(s.endSec) &&
        s.endSec > s.startSec &&
        s.endSec - s.startSec <= 60 &&
        distance(s) <= 20
    )
    .sort((a, b) => distance(a) - distance(b))
    .slice(0, 5)
    .sort((a, b) => a.startSec - b.startSec)
}

export function noteExcerpt(
  meeting: MeetingDetail,
  note: RecordingNote
): TranscriptSegment | undefined {
  const { excerpt } = note
  if (!excerpt || !meeting.transcriptRevision || excerpt.revision !== meeting.transcriptRevision)
    return
  return nearbySpeech(meeting.transcript, note.atSec).find((s) => s.id === excerpt.segmentId)
}

export function canPlayNote(meeting: MeetingDetail, note: RecordingNote): boolean {
  const starts = meeting.recordingStartsSec ?? meeting.transcript?.segmentStartsSec
  return (
    Number.isFinite(note.atSec) &&
    note.atSec >= 0 &&
    note.atSec < meeting.durationSec + 1 &&
    meeting.audioSegments > 0 &&
    (starts ? validStarts(starts, meeting.audioSegments) : meeting.audioSegments === 1)
  )
}
