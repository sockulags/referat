import { describe, expect, it, vi } from 'vitest'
import type { Transcript } from '../shared/types'
import {
  applyCorrection,
  correctTranscript,
  correctionChunks,
  keepsTheWords,
  parseNumberedLines,
  withCorrectionFrom
} from './transcriptCorrection'
import { applyGlossary } from './glossary'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

function transcript(...texts: string[]): Transcript {
  return {
    language: 'sv',
    text: texts.join(' '),
    segments: texts.map((text, i) => ({ startSec: i * 5, endSec: i * 5 + 5, text, speaker: 'S1' }))
  }
}

/** A model that answers with the given lines, numbered. */
function answering(...lines: string[]): (input: string) => Promise<string> {
  return async () => lines.map((line, i) => `[${i + 1}] ${line}`).join('\n')
}

describe('agent correction', () => {
  it('only replaces numbered lines and preserves the times and unchanged segments', async () => {
    const before = transcript('hej', 'mitt i', 'slut')
    const full = vi.fn()
    const result = await correctTranscript(
      before,
      full,
      async () => '[1] Hej!\r\n[3] Slut.\r\nKLAR'
    )
    expect(result.text).toBe('Hej! mitt i Slut.')
    expect(result.segments[1]).toEqual(before.segments[1])
    expect(result.segments[2]).toMatchObject({ startSec: 10, endSec: 15, originalText: 'slut' })
    expect(full).not.toHaveBeenCalled()
  })

  it('accepts a complete answer without edits', async () => {
    const full = vi.fn()
    const result = await correctTranscript(transcript('Hej!'), full, async () => 'KLAR')
    expect(result).toMatchObject({ corrected: true, text: 'Hej!' })
    expect(full).not.toHaveBeenCalled()
  })

  it.each([
    '',
    '[1] Hej',
    '[1] Hej\n[1] Hej\nKLAR',
    '[2] Då\n[1] Hej\nKLAR',
    '[0] Hej\nKLAR',
    '[3] Då\nKLAR',
    '[1] \nKLAR',
    'Svar:\nKLAR'
  ])('retries malformed edits in full (%j)', async (answer) => {
    const full = vi.fn(answering('Hej!', 'Då.'))
    const result = await correctTranscript(transcript('hej', 'då'), full, async () => answer)
    expect(full).toHaveBeenCalledWith('[1] hej\n[2] då')
    expect(result.text).toBe('Hej! Då.')
  })

  it('bounds concurrent requests and applies out-of-order results to the right chunk', async () => {
    const before = transcript(...Array.from({ length: 341 }, (_, i) => 'rad ' + i))
    const finish: ((answer: string) => void)[] = []
    const pending = correctTranscript(
      before,
      vi.fn(),
      () => new Promise((resolve) => finish.push(resolve))
    )
    expect(finish).toHaveLength(4)
    finish[3]('KLAR')
    finish[2]('[1] Rad 170\nKLAR')
    finish[0]('[1] Rad 0\nKLAR')
    finish[1]('KLAR')
    await vi.waitFor(() => expect(finish).toHaveLength(5))
    finish[4]('[1] Rad 340\nKLAR')
    const result = await pending
    expect([0, 85, 170, 255, 340].map((i) => result.segments[i].text)).toEqual([
      'Rad 0',
      'rad 85',
      'Rad 170',
      'rad 255',
      'Rad 340'
    ])
  })

  it('drains outstanding requests and discards edits when the full retry also fails', async () => {
    const before = transcript(...Array(86).fill('hej'))
    let release!: (value: string) => void
    const slow = new Promise<string>((resolve) => {
      release = resolve
    })
    const done = vi.fn()
    const pending = correctTranscript(before, answering('Hej!'), async (input) =>
      input.includes('[2]') ? 'invalid' : slow
    ).finally(done)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(done).not.toHaveBeenCalled()
    release('[1] Hej!\nKLAR')
    await expect(pending).rejects.toThrow(/antal segment/)
    expect(before.segments[85].text).toBe('hej')
  })
})

describe('correctTranscript', () => {
  it('corrects a misheard term and keeps what was heard and the times', async () => {
    const before = transcript('vi kör kuber netes nu', 'eh det funkar')
    const after = await correctTranscript(
      before,
      answering('Vi kör Kubernetes nu.', 'Eh, det funkar.')
    )
    expect(after.corrected).toBe(true)
    expect(after.segments[0]).toMatchObject({
      startSec: 0,
      endSec: 5,
      speaker: 'S1',
      text: 'Vi kör Kubernetes nu.',
      correctedText: 'Vi kör Kubernetes nu.',
      originalText: 'vi kör kuber netes nu'
    })
    expect(after.text).toBe('Vi kör Kubernetes nu. Eh, det funkar.')
    expect(after.originalText).toBe('vi kör kuber netes nu eh det funkar')
  })

  it('sends what was heard, not an earlier glossary result', async () => {
    const seen = vi.fn(answering('a'))
    const before = transcript('x')
    before.segments[0] = { ...before.segments[0], text: 'Kubernetes', originalText: 'kuber netes' }
    await correctTranscript(before, seen)
    expect(seen).toHaveBeenCalledWith('[1] kuber netes')
  })

  it('throws, and changes nothing, when the answer has another number of segments', async () => {
    const before = transcript('ett', 'två', 'tre')
    await expect(correctTranscript(before, answering('Ett.', 'Två tre.'))).rejects.toThrow(
      /Rättningen hoppades över/
    )
    expect(before.segments.map((s) => s.text)).toEqual(['ett', 'två', 'tre'])
  })

  it('says so when the model answered nothing, and names counts, not text, on a mismatch', async () => {
    await expect(correctTranscript(transcript('ett'), async () => '  ')).rejects.toThrow(
      'Rättningen hoppades över: modellen gav ett tomt svar'
    )
    await expect(
      correctTranscript(transcript('ett', 'två'), answering('Ett hemligt ord.'))
    ).rejects.toMatchObject({ rawDetail: 'Väntade 2 numrerade rader (segment 1–2), fick 1.' })
  })

  it('checks every chunk of a long meeting', async () => {
    const texts = Array.from({ length: 400 }, (_, i) => `mening nummer ${i} som är ganska lång`)
    const correct = vi.fn(async (input: string) => input)
    const after = await correctTranscript(transcript(...texts), correct)
    expect(correct.mock.calls.length).toBeGreaterThan(1)
    expect(after.segments).toHaveLength(400)
    expect(after.segments.every((s) => s.correctedText === undefined)).toBe(true)
  })
})

describe('applyCorrection', () => {
  it('keeps what was heard where a line lost most of its words', () => {
    const before = transcript('eh alltså jag menar att vi liksom borde eh ta det sen')
    const after = applyCorrection(before, ['Vi borde ta det sen.'])
    expect(after.segments[0].text).toBe(before.segments[0].text)
    expect(after.segments[0]).not.toHaveProperty('correctedText')
    expect(after.corrected).toBe(true)
  })
})

describe('withCorrectionFrom', () => {
  const before = transcript('kuber netes', 'eh ja')
  const corrected = applyCorrection(before, ['Kubernetes', 'Eh, ja.'])

  it('keeps what changed meanwhile, such as a renamed speaker', () => {
    const renamed = { ...before, speakers: { S1: 'Anna' } }
    const merged = withCorrectionFrom(renamed, corrected)!
    expect(merged.speakers).toEqual({ S1: 'Anna' })
    expect(merged.corrected).toBe(true)
    expect(merged.segments.map((s) => s.text)).toEqual(['Kubernetes', 'Eh, ja.'])
    expect(merged.segments[0].originalText).toBe('kuber netes')
  })

  it('drops the correction when the segments are no longer the ones corrected', () => {
    expect(withCorrectionFrom(transcript('något annat', 'eh ja'), corrected)).toBeNull()
    expect(withCorrectionFrom(transcript('kuber netes'), corrected)).toBeNull()
  })
})

describe('the correction and the glossary', () => {
  const term = {
    id: 't1',
    canonical: 'Azure DevOps',
    variants: ['asur devops'],
    updatedAt: ''
  }

  it('applies the glossary on top of the correction, and keeps it when a term goes', () => {
    const corrected = applyCorrection(transcript('kuber netes och asur devops'), [
      'Kubernetes och asur devops.'
    ])
    const withTerm = applyGlossary(corrected, [term]).transcript
    expect(withTerm.segments[0].text).toBe('Kubernetes och Azure DevOps.')
    expect(withTerm.segments[0].originalText).toBe('kuber netes och asur devops')

    const termRemoved = applyGlossary(withTerm, []).transcript
    expect(termRemoved.segments[0].text).toBe('Kubernetes och asur devops.')
    expect(termRemoved.segments[0].originalText).toBe('kuber netes och asur devops')
    expect(termRemoved.text).toBe('Kubernetes och asur devops.')
  })
})

describe('numbered lines', () => {
  it('reads an answer in a code fence and refuses one with a skipped number', () => {
    expect(parseNumberedLines('```\n[1] Ett.\n\n[2] Två.\n```', 2)).toEqual(['Ett.', 'Två.'])
    expect(parseNumberedLines('[1] Ett.\n[3] Tre.', 2)).toBeNull()
    expect(parseNumberedLines('Här är texten:\n[1] Ett.', 1)).toBeNull()
  })

  it('splits by size and keeps every segment in exactly one chunk', () => {
    const chunks = correctionChunks(Array.from({ length: 10 }, () => 'x'.repeat(1500)))
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.flat()).toEqual([...Array(10).keys()])
  })

  it('allows a few words more or less, not a rewrite', () => {
    expect(keepsTheWords('kuber netes är bra', 'Kubernetes är bra.')).toBe(true)
    expect(keepsTheWords('a b c d e f g h i j k l', 'a b c')).toBe(false)
    expect(keepsTheWords('a b', '')).toBe(false)
  })
})
