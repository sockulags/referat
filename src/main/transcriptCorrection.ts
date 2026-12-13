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

// Shorter agent requests keep output latency down. Limit simultaneous CLI processes.
const AGENT_CHARS = 3000
const AGENT_SEGMENTS = 110
const AGENT_CONCURRENCY = 3

/** Sends one chunk of numbered lines to the model and returns its answer. */
export type CorrectChunk = (numberedLines: string) => Promise<string>

/** What the provider heard, before any correction or glossary. */
function heard(seg: TranscriptSegment): string {
  return seg.originalText ?? seg.text
}

/** Group segment indexes by text size and line count without splitting a segment. */
export function correctionChunks(
  texts: string[],
  maxChars = CHUNK_CHARS,
  maxSegments = CHUNK_SEGMENTS
): number[][] {
  const chunks: number[][] = []
  let current: number[] = []
  let size = 0
  texts.forEach((text, i) => {
    if (current.length > 0 && (size + text.length > maxChars || current.length >= maxSegments)) {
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
  correct: CorrectChunk,
  changesOnly?: CorrectChunk
): Promise<Transcript> {
  const texts = transcript.segments.map(heard)
  const corrected: string[] = [...texts]
  const chunks = changesOnly
    ? correctionChunks(texts, AGENT_CHARS, AGENT_SEGMENTS)
    : correctionChunks(texts)
  const width = changesOnly ? AGENT_CONCURRENCY : 1
  for (let start = 0; start < chunks.length; start += width) {
    // Drain in-flight requests before a failed correction can release the pipeline.
    const results = await Promise.allSettled(
      chunks.slice(start, start + width).map(async (chunk) => {
        const originals = chunk.map((i) => texts[i])
        const input = numberedLines(originals)
        const edits = changesOnly && parseChanges(await changesOnly(input), originals)
        const lines = edits ?? (await correctFullChunk(chunk, input, correct))
        chunk.forEach((index, i) => (corrected[index] = lines[i]))
      })
    )
    for (const result of results) if (result.status === 'rejected') throw result.reason
  }
  return applyCorrection(transcript, corrected)
}

// A missing end marker may mean the output was cut off. Retry the whole chunk
// in the strict format instead of silently treating the remaining lines as unchanged.
function parseChanges(answer: string, originals: string[]): string[] | null {
  const lines = answer
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.pop() !== 'KLAR') return null
  const result = [...originals]
  let previous = 0
  for (const line of lines) {
    const match = /^\[(\d+)\]\s+(.+)$/.exec(line)
    if (!match) return null
    const number = Number(match[1])
    if (number <= previous || number > result.length) return null
    result[number - 1] = match[2]
    previous = number
  }
  return result
}

async function correctFullChunk(
  chunk: number[],
  input: string,
  correct: CorrectChunk
): Promise<string[]> {
  const answer = await correct(input)
  if (!answer.trim()) {
    throw new UserFacingError('Rättningen hoppades över: modellen gav ett tomt svar')
  }
  const lines = parseNumberedLines(answer, chunk.length)
  if (!lines) {
    // The detail names counts, not text: it is stored with the meeting's metadata.
    const numbered = answer.split(/\r?\n/).filter((l) => /^\s*\[\d+\]/.test(l)).length
    throw new UserFacingError(
      'Rättningen hoppades över: svaret hade inte samma antal segment som transkriptet',
      `Väntade ${chunk.length} numrerade rader (segment ${chunk[0] + 1}–${chunk.at(-1)! + 1}), fick ${numbered}.`
    )
  }
  return lines
}

/**
 * Carry a finished correction over to the transcript as it is now. The
 * correction can take minutes, and meanwhile the user may have renamed a
 * speaker, which writes the transcript too. Only the text fields are taken;
 * null when the segments are no longer the ones that were corrected.
 */
export function withCorrectionFrom(current: Transcript, corrected: Transcript): Transcript | null {
  const same =
    current.segments.length === corrected.segments.length &&
    current.segments.every(
      (seg, i) =>
        seg.startSec === corrected.segments[i].startSec &&
        seg.endSec === corrected.segments[i].endSec &&
        (seg.originalText ?? seg.text) ===
          (corrected.segments[i].originalText ?? corrected.segments[i].text)
    )
  if (!same) return null
  const textOf = <T extends Transcript | TranscriptSegment>(target: T, source: T): T => {
    const next = { ...target, text: source.text }
    delete next.originalText
    delete next.correctedText
    if (source.originalText !== undefined) next.originalText = source.originalText
    if (source.correctedText !== undefined) next.correctedText = source.correctedText
    return next
  }
  return {
    ...textOf(current, corrected),
    segments: current.segments.map((seg, i) => textOf(seg, corrected.segments[i])),
    corrected: true
  }
}
