import { describe, expect, it } from 'vitest'
import { passes, splitPhrases, wordError, edits } from './comparison'

describe('TinyASR comparison', () => {
  it('only adds an extra beam 4 pass when given phrases', () => {
    expect(passes(splitPhrases(' ,\n '))).toEqual([
      { beam: 1, phrases: [] },
      { beam: 4, phrases: [] }
    ])
    expect(passes(splitPhrases(' Örebro, GitHub Actions\nÖrebro; '))).toEqual([
      { beam: 1, phrases: [] },
      { beam: 4, phrases: [] },
      { beam: 4, phrases: ['Örebro', 'GitHub Actions'] }
    ])
  })
  it('aligns subsequent words after dropped or inserted words', () => {
    expect(edits(['en', 'fin', 'dag'], ['en', 'dag'])).toEqual({ count: 1, changed: new Set() })
    expect(edits(['ses', 'idag'], ['vi', 'ses', 'imorgon'])).toEqual({
      count: 2,
      changed: new Set([0, 2])
    })
  })
  it('reports WER against the reference only, including insertions and Swedish characters', () => {
    expect(wordError('Hej Örebro!', 'HEJ, Örebro.')).toBe(0)
    expect(wordError('Får gå', 'Far gå')).toBe(0.5)
    expect(wordError('test', 'a long test')).toBe(2)
    expect(wordError('test', '')).toBe(1)
    expect(wordError('', 'hello')).toBeUndefined()
  })
})

import { summarize, recurrent } from './historyStats'
import type { ErrorPair, Result } from './comparison'

describe('TinyASR lab history', () => {
  const base: Result = { beam: 1, phrases: [], ms: 95.1, text: 'far far', words: [] }
  it('separates language and beam and counts the same error only once per recording', () => {
    const first = summarize('a', 'sv', 2, [base, { ...base, beam: 4 }], 'Får får', 1.3)
    const second = summarize('b', 'sv', 3, [base], 'Får får', 1.3)
    const english = summarize('c', 'en', 2, [base], 'Får får', 1.3)
    expect(recurrent([first, english])).toEqual([])
    expect(recurrent([first, second, english])).toEqual([
      { label: 'SV · Beam 1 · får → far', count: 2 }
    ])
    expect(first.passes[0].errors).toHaveLength(2)
  })
  it('handles omissions, extra words, absent references and empty output', () => {
    const make = (ref: string, text: string): ErrorPair[] =>
      summarize('a', 'sv', 2, [{ ...base, text }], ref, 1.3).passes[0].errors
    expect(make('hej nu', 'nu')).toEqual([['hej', '']])
    expect(make('hej', 'hej du')).toEqual([['', 'du']])
    expect(make('hej', '')).toEqual([['hej', '']])
    expect(make('', 'hej')).toEqual([])
    expect(make('Bra!', 'bra')).toEqual([])
  })
})
