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
