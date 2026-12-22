import { describe, it, expect } from 'vitest'
import type { Transcript } from '../shared/types'
import { renameSpeakerInTranscript } from './transcriptSpeakers'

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
