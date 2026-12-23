// Attribute speech to an audio input using recorded levels.
import type { Transcript, TranscriptSegment } from '../shared/types'
import type { LevelEnvelope } from '../shared/levels'
import { levelToDb } from '../shared/levels'

export const MIC_SPEAKER = 'MIC'
export const SYSTEM_SPEAKER = 'SYS'

/** What the microphone's speaker is called before the user gives a name. */
export const MIC_FALLBACK_NAME = 'Jag'

const SYSTEM_NAME = 'Övriga'

/**
 * How much louder one source must be before a segment is attributed to it.
 * Open speakers bleed into the microphone even with echo cancellation on, so a
 * segment where the two sides are close is left unattributed: a missing label
 * is honest, a wrong one in a protocol is not.
 */
const MARGIN_DB = 6

/** Below this both sides are effectively silent and there is nothing to judge. */
const SILENCE_DB = -55

/**
 * Loudness of one source over a time range, as the mean of the louder half of
 * its samples. A plain mean would be dragged down by the pauses inside a
 * segment, and equally so for both sides, but the trimmed value tracks "how
 * loud did this source actually get" — which is the question being asked.
 *
 * Returns null when the range falls outside the recorded envelope.
 */
function loudnessDb(levels: number[], rate: number, fromSec: number, toSec: number): number | null {
  const start = Math.max(0, Math.floor(fromSec * rate))
  const end = Math.min(levels.length, Math.ceil(toSec * rate))
  if (end <= start) return null
  const values = levels.slice(start, end).map(levelToDb)
  values.sort((a, b) => b - a)
  const take = Math.max(1, Math.ceil(values.length / 2))
  let sum = 0
  for (let i = 0; i < take; i++) sum += values[i]
  return sum / take
}

function sourceDifference(segment: TranscriptSegment, envelope: LevelEnvelope): number | undefined {
  const { rate } = envelope
  const mic = loudnessDb(envelope.mic, rate, segment.startSec, segment.endSec)
  const system = loudnessDb(envelope.system, rate, segment.startSec, segment.endSec)
  if (mic === null || system === null) return undefined
  if (mic < SILENCE_DB && system < SILENCE_DB) return undefined
  return mic - system
}

function pickSource(segment: TranscriptSegment, envelope: LevelEnvelope): string | undefined {
  const diff = sourceDifference(segment, envelope)
  if (diff === undefined) return
  if (diff >= MARGIN_DB) return MIC_SPEAKER
  if (diff <= -MARGIN_DB) return SYSTEM_SPEAKER
  return undefined
}

// A live phrase can contain both a question and its reply. Split only if
// both sources have clear evidence, and never split previously edited text.
function labelSources(seg: TranscriptSegment, envelope: LevelEnvelope): TranscriptSegment[] {
  const times = seg.wordTimes
  if (times?.length && !seg.originalText && !seg.correctedText) {
    const words = seg.text.trim().split(/\s+/)
    if (words.length === times.length) {
      const parts: TranscriptSegment[] = []
      for (const [i, [start, end]] of times.entries()) {
        const token = {
          text: words[i],
          ...(seg.timed ? { timed: true } : {}),
          startSec: Math.max(seg.startSec, start),
          endSec: Math.min(seg.endSec, end)
        }
        const last = parts.at(-1)
        const source = token.endSec > token.startSec ? pickSource(token, envelope) : undefined
        if (last && (!source || !last.speaker || last.speaker === source)) {
          last.text += ' ' + token.text
          last.endSec = Math.max(last.endSec, token.endSec)
          last.speaker ??= source
        } else parts.push({ ...token, speaker: source })
      }
      if (parts.length > 1) {
        parts[0].startSec = seg.startSec
        parts[parts.length - 1].endSec = seg.endSec
        return parts
      }
    }
  }
  const speaker = pickSource(seg, envelope)
  return [speaker ? { ...seg, speaker } : seg]
}

/**
 * Attribute each segment to the microphone or the system audio. Returns the
 * transcript unchanged — the same object — whenever the envelope cannot
 * support an answer, so callers can skip the write.
 */
export function attributeBySource(
  transcript: Transcript,
  envelope: LevelEnvelope,
  micName: string = MIC_FALLBACK_NAME,
  previous = transcript.speakers ?? {}
): Transcript {
  // A meeting recorded without system audio is all microphone. Saying so adds
  // no information, and everyone in the room would be labelled as the user.
  if (envelope.mic.length === 0 || envelope.system.length === 0) return transcript
  if (!(envelope.rate > 0)) return transcript
  if (transcript.segments.length === 0) return transcript
  // Keep labels saved by earlier versions.
  if (transcript.segments.some((seg) => seg.speaker)) return transcript

  const segments = transcript.segments.flatMap((seg) => labelSources(seg, envelope))
  if (!segments.some((seg) => seg.speaker)) return transcript

  const speakers: Record<string, string> = {}
  for (const id of [MIC_SPEAKER, SYSTEM_SPEAKER]) {
    if (segments.some((seg) => seg.speaker === id)) {
      speakers[id] = previous[id] ?? (id === MIC_SPEAKER ? micName : SYSTEM_NAME)
    }
  }
  return { ...transcript, segments, speakers }
}
