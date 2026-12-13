import type { Transcript, TranscriptSegment } from '../shared/types'
/** Order of first appearance of speaker ids across the segments. */
export function speakerOrder(segments: TranscriptSegment[]): string[] {
  const order: string[] = []
  for (const seg of segments) {
    if (seg.speaker && !order.includes(seg.speaker)) order.push(seg.speaker)
  }
  return order
}

/** Ignore absent or misaligned timings from older engines and providers. */
export function wordTimes(
  value: unknown,
  text: string,
  offset = 0
): Pick<TranscriptSegment, 'wordTimes'> {
  if (!Array.isArray(value) || !value.length || value.length !== text.trim().split(/\s+/).length)
    return {}
  const times: [number, number][] = []
  let last = 0
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2) return {}
    const [start, end] = pair
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < last || end < start) return {}
    last = end
    times.push([offset + start, offset + end])
  }
  return { wordTimes: times }
}
/**
 * Set a speaker's display name (trimmed). An empty name reverts to the
 * default 'Talare N' for that speaker's first-appearance position.
 * No-op when the transcript has no such speaker.
 */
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
/**
 * Transcript text with speaker attribution, for the {{transcript}} slot in
 * the prompt template. Consecutive segments by the same speaker are grouped
 * into one "Name: text" paragraph; paragraphs are separated by blank lines.
 * Transcripts without speakers return the plain text unchanged.
 */
export function speakerAttributedText(transcript: Transcript): string {
  if (!transcript.segments.some((seg) => seg.speaker)) return transcript.text

  const names = transcript.speakers ?? {}
  const paragraphs: string[] = []
  let currentSpeaker: string | undefined
  let currentTexts: string[] = []

  const flush = (): void => {
    const joined = currentTexts.join(' ').trim()
    currentTexts = []
    if (!joined) return
    const name = currentSpeaker ? names[currentSpeaker] || currentSpeaker : ''
    paragraphs.push(name ? `${name}: ${joined}` : joined)
  }

  for (const seg of transcript.segments) {
    if (currentTexts.length > 0 && seg.speaker !== currentSpeaker) flush()
    currentSpeaker = seg.speaker
    currentTexts.push(seg.text)
  }
  flush()

  return paragraphs.join('\n\n')
}
