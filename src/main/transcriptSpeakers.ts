import type { Transcript, TranscriptSegment } from '../shared/types'
/** Order of first appearance of speaker ids across the segments. */
function speakerOrder(segments: TranscriptSegment[]): string[] {
  const order: string[] = []
  for (const seg of segments) {
    if (seg.speaker && !order.includes(seg.speaker)) order.push(seg.speaker)
  }
  return order
}

export function renameSpeakerInTranscript(
  transcript: Transcript,
  speakerId: string,
  name: string
): Transcript {
  const current = transcript.speakers
  if (!current || !(speakerId in current)) return transcript

  const trimmed = name.trim()
  let next: string
  if (trimmed) {
    next = trimmed
  } else {
    const order = speakerOrder(transcript.segments)
    const index = order.indexOf(speakerId)
    // Speaker in the map but not in any segment: number it after the rest.
    next = `Talare ${index >= 0 ? index + 1 : order.length + 1}`
  }

  return { ...transcript, speakers: { ...current, [speakerId]: next } }
}
