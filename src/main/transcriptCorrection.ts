// The AI correction of a finished transcript. The summary's backend gets the
// segments as numbered lines and corrects misheard words, names, terms and
// punctuation; everything else stays word for word. Its text is kept as its
// own layer, `correctedText`, between the provider's text (`originalText`)
// and the glossary, so a later glossary change starts from the corrected text
// instead of wiping the correction out.

import type { Transcript, TranscriptSegment } from '../shared/types'
import { UserFacingError } from './providers/shared'

/**
 * A chunk stays well under the 4096 tokens an answer may use, since the
 * answer repeats the chunk. Long meetings are corrected chunk by chunk.
 */
const CHUNK_CHARS = 4000
const CHUNK_SEGMENTS = 150

/** Sends one chunk of numbered lines to the model and returns its answer. */
export type CorrectChunk = (numberedLines: string) => Promise<string>

/** What the provider heard, before any correction or glossary. */
function heard(seg: TranscriptSegment): string {
  return seg.originalText ?? seg.text
}

/** Segment indexes in chunks of at most CHUNK_CHARS characters and CHUNK_SEGMENTS lines. */
export function correctionChunks(texts: string[]): number[][] {
  const chunks: number[][] = []
  let current: number[] = []
  let size = 0
  texts.forEach((text, i) => {
    if (
      current.length > 0 &&
      (size + text.length > CHUNK_CHARS || current.length >= CHUNK_SEGMENTS)
    ) {
      chunks.push(current)
      current = []
      size = 0
    }
    current.push(i)
    size += text.length
  })
  if (current.length > 0) chunks.push(current)
  return chunks
}

export function numberedLines(texts: string[]): string {
  return texts.map((text, i) => `[${i + 1}] ${text.replace(/\s+/g, ' ').trim()}`).join('\n')
}

/**
 * The corrected lines, in order, or null unless the answer has exactly one
 * line for each of the `count` segments. Blank lines and code fences around
 * the answer are allowed; anything else outside the numbered lines is not.
 */
export function parseNumberedLines(answer: string, count: number): string[] | null {
  const lines: string[] = []
  for (const raw of answer.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('```')) continue
    const match = /^\[(\d+)\]\s?(.*)$/.exec(line)
    if (!match || Number(match[1]) !== lines.length + 1) return null
    lines.push(match[2].trim())
  }
  return lines.length === count ? lines : null
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

/**
 * A correction fixes words, it does not rewrite. A line that gained or lost
 * many words was rewritten or cut, so the segment keeps what was heard.
 */
export function keepsTheWords(before: string, after: string): boolean {
  const a = wordCount(before)
  const b = wordCount(after)
  return b > 0 && Math.abs(a - b) <= Math.max(2, Math.ceil(a * 0.25))
}

/**
 * Put the corrected lines into the transcript. A segment the correction did
 * not change, or changed too much, keeps no correction of its own. The
 * transcript is marked corrected either way, so it is not sent again.
 */
export function applyCorrection(transcript: Transcript, corrected: string[]): Transcript {
  const segments = transcript.segments.map((seg, i) => {
    const original = heard(seg)
    const next: TranscriptSegment = { ...seg }
    delete next.correctedText
    const line = corrected[i]?.trim() ?? ''
    if (line && line !== original && keepsTheWords(original, line)) {
      next.correctedText = line
      next.originalText = original
      next.text = line
    } else {
      next.text = original
      delete next.originalText
    }
    return next
  })
  const next: Transcript = { ...transcript, segments, corrected: true }
  delete next.correctedText
  if (segments.some((seg) => seg.correctedText !== undefined)) {
    // The provider's full text may not be the segments joined, but the
    // corrected one is: there is no other corrected full text to keep.
    next.originalText = transcript.originalText ?? transcript.text
    next.correctedText = segments.map((seg) => seg.text).join(' ')
    next.text = next.correctedText
  }
  return next
}

/**
 * Correct the whole transcript, chunk by chunk. Throws when a chunk comes back
 * with another number of lines: the transcript is then left as it was, since a
 * shifted line would put words at the wrong time.
 */
export async function correctTranscript(
  transcript: Transcript,
  correct: CorrectChunk
): Promise<Transcript> {
  const texts = transcript.segments.map(heard)
  const corrected: string[] = [...texts]
  for (const chunk of correctionChunks(texts)) {
    const answer = await correct(numberedLines(chunk.map((i) => texts[i])))
    const lines = parseNumberedLines(answer, chunk.length)
    if (!lines) {
      throw new UserFacingError(
        'Rättningen hoppades över: svaret hade inte samma antal segment som transkriptet',
        answer.slice(0, 2000)
      )
    }
    chunk.forEach((segmentIndex, i) => (corrected[segmentIndex] = lines[i]))
  }
  return applyCorrection(transcript, corrected)
}
