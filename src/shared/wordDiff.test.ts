import { describe, expect, it } from 'vitest'
import { diffWords } from './wordDiff'

describe('diffWords', () => {
  it('marks the words the correction replaced, with what was heard', () => {
    expect(diffWords('vi kör kuber netes i molnet', 'Vi kör Kubernetes i molnet.')).toEqual([
      { text: 'Vi kör' },
      { text: 'Kubernetes', heard: 'kuber netes' },
      { text: 'i molnet.' }
    ])
  })

  it('does not mark punctuation or capital letters', () => {
    expect(diffWords('eh ja vi tar det sen', 'Eh, ja, vi tar det sen.')).toEqual([
      { text: 'Eh, ja, vi tar det sen.' }
    ])
  })

  it('leaves words that were only removed out', () => {
    expect(diffWords('det det är bra', 'det är bra')).toEqual([{ text: 'det är bra' }])
  })

  it('marks added words together with the word before them', () => {
    expect(diffWords('en ny annonsmall till', 'en ny Annonsmall CMS till')).toEqual([
      { text: 'en ny' },
      { text: 'Annonsmall CMS', heard: 'annonsmall' },
      { text: 'till' }
    ])
    expect(diffWords('bra', 'Mycket bra')).toEqual([{ text: 'Mycket', heard: '' }, { text: 'bra' }])
  })
})
