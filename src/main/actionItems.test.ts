import { describe, expect, it, vi } from 'vitest'
import type { Transcript, ActionItem } from '../shared/types'

// Only the pure helpers are tested here; extraction itself runs through the
// pipeline, whose test replaces this module.
vi.mock('./storage', () => ({}))
vi.mock('./settings', () => ({}))
vi.mock('./glossary', () => ({}))
vi.mock('./providers/summary', () => ({}))

const {
  parseActionItems: parse,
  meetingDateText,
  sanitizeActionItems
} = await import('./actionItems')

const transcript: Transcript = {
  language: 'sv',
  text: '',
  segments: [{ id: 'one', startSec: 790, endSec: 791, text: 'Jag skickar kravlistan.' }]
}
function parseActionItems(answer: string): ActionItem[] {
  return parse(answer, 'm', transcript)
}
describe('parseActionItems', () => {
  it('reads the list from an answer with text and code fences around it', () => {
    const answer =
      'Här är punkterna:\n```json\n[{"text":"Skicka kravlistan","owner":"Anna","due":"2026-10-17","sources":[1]}]\n```'
    const [item] = parseActionItems(answer)
    expect(item).toMatchObject({
      text: 'Skicka kravlistan',
      owner: 'Anna',
      due: '2026-10-17',
      evidence: expect.objectContaining({
        claims: [expect.objectContaining({ segmentIds: ['one'] })]
      })
    })
    expect(item.id).toEqual(expect.any(String))
  })

  it('is an empty list when the meeting had no action items', () => {
    expect(parseActionItems('[]')).toEqual([])
  })

  it('rejects an answer without a list instead of storing "none"', () => {
    expect(() => parseActionItems('Inga actionpunkter.')).toThrow(/lista/)
    expect(() => parseActionItems('[{"text": "trasig"')).toThrow(/lista/)
  })

  it('drops entries without text and cleans the rest', () => {
    const items = parseActionItems(
      JSON.stringify([
        { text: '   ', owner: 'Anna' },
        'ingen punkt',
        { text: '  Boka\n workshop  ', owner: 42, due: 'fredag', at: 'snart' }
      ])
    )
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ text: 'Boka workshop', owner: '', due: '' })
    expect(items[0].atSec).toBeUndefined()
  })

  it('accepts real dates only', () => {
    const items = parseActionItems(
      JSON.stringify([
        { text: 'a', due: '2026-02-28' },
        { text: 'b', due: '2026-02-30' }
      ])
    )
    expect(items.map((i) => i.due)).toEqual(['2026-02-28', ''])
  })

  it('ignores every model time even if it looks valid', () => {
    const [item] = parseActionItems('[{"text":"a","at":"1:02:03","sources":[2]}]')
    expect(item.atSec).toBeUndefined()
    expect(item.evidence?.claims[0].invalid).toBe(1)
  })

  it('caps a runaway list', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ text: `punkt ${i}` }))
    expect(parseActionItems(JSON.stringify(many))).toHaveLength(50)
  })
})

describe('sanitizeActionItems', () => {
  it('keeps what the user typed, including an item still without text', () => {
    const items = [
      { id: 'a1', text: 'Skicka kravlistan', owner: 'Anna', due: '2026-10-17', atSec: 790 },
      { id: 'a2', text: '', owner: '', due: '' }
    ]
    expect(sanitizeActionItems(items)).toEqual(items)
  })

  it('cleans what it cannot trust and drops what is not an item', () => {
    const [item, ...rest] = sanitizeActionItems([
      { text: 'Boka workshop', owner: '  Jonas  ', due: '2026-02-30', atSec: -3 },
      'inte en punkt',
      null
    ])
    expect(rest).toEqual([])
    expect(item).toMatchObject({ text: 'Boka workshop', owner: 'Jonas', due: '' })
    expect(item.id).toEqual(expect.any(String))
    expect(item.atSec).toBeUndefined()
  })

  it('is empty for anything that is not a list', () => {
    expect(sanitizeActionItems({ text: 'x' })).toEqual([])
  })
})

describe('meetingDateText', () => {
  it('names the weekday and gives the ISO date to count from', () => {
    expect(meetingDateText('2026-10-10T08:00:00')).toBe('lördag 10 oktober 2026 (2026-10-10)')
  })
})
