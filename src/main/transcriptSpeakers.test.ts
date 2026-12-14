import { describe, it, expect } from 'vitest'
import type { Transcript } from '../shared/types'
import { renameSpeakerInTranscript, speakerAttributedText } from './transcriptSpeakers'

function transcriptOf(segments: { startSec: number; endSec: number; text: string }[]): Transcript {
  return {
    language: 'sv',
    segments,
    text: segments
      .map((s) => s.text)
      .join(' ')
      .trim()
  }
}

describe('renameSpeakerInTranscript', () => {
  const base: Transcript = {
    ...transcriptOf([
      { startSec: 0, endSec: 5, text: 'A' },
      { startSec: 5, endSec: 10, text: 'B' }
    ]),
    segments: [
      { startSec: 0, endSec: 5, text: 'A', speaker: 'S1' },
      { startSec: 5, endSec: 10, text: 'B', speaker: 'S2' }
    ],
    speakers: { S1: 'Talare 1', S2: 'Talare 2' }
  }

  it('sets a trimmed display name', () => {
    const renamed = renameSpeakerInTranscript(base, 'S1', '  Anna  ')
    expect(renamed.speakers).toEqual({ S1: 'Anna', S2: 'Talare 2' })
    expect(base.speakers).toEqual({ S1: 'Talare 1', S2: 'Talare 2' })
  })

  it('reverts to the default name when given an empty/whitespace name', () => {
    const renamed = renameSpeakerInTranscript(base, 'S2', 'Bertil')
    const reverted = renameSpeakerInTranscript(renamed, 'S2', '   ')
    expect(reverted.speakers).toEqual({ S1: 'Talare 1', S2: 'Talare 2' })
  })

  it('is a no-op for an unknown speaker id or a transcript without speakers', () => {
    expect(renameSpeakerInTranscript(base, 'S9', 'Anna')).toBe(base)
    const plain = transcriptOf([{ startSec: 0, endSec: 5, text: 'A' }])
    expect(renameSpeakerInTranscript(plain, 'S1', 'Anna')).toBe(plain)
  })
})

describe('speakerAttributedText', () => {
  it('returns plain text unchanged when the transcript has no speakers', () => {
    const t = transcriptOf([{ startSec: 0, endSec: 5, text: 'Hej på er' }])
    expect(speakerAttributedText(t)).toBe('Hej på er')
  })

  it('groups consecutive segments by speaker into named paragraphs', () => {
    const t: Transcript = {
      language: 'sv',
      text: 'A B C D',
      segments: [
        { startSec: 0, endSec: 2, text: 'A', speaker: 'S1' },
        { startSec: 2, endSec: 4, text: 'B', speaker: 'S1' },
        { startSec: 4, endSec: 6, text: 'C', speaker: 'S2' },
        { startSec: 6, endSec: 8, text: 'D', speaker: 'S1' }
      ],
      speakers: { S1: 'Anna', S2: 'Talare 2' }
    }
    expect(speakerAttributedText(t)).toBe('Anna: A B\n\nTalare 2: C\n\nAnna: D')
  })

  it('falls back to the raw speaker id when the speakers map lacks a name', () => {
    const t: Transcript = {
      language: 'sv',
      text: 'A',
      segments: [{ startSec: 0, endSec: 2, text: 'A', speaker: 'S1' }],
      speakers: {}
    }
    expect(speakerAttributedText(t)).toBe('S1: A')
  })
})
