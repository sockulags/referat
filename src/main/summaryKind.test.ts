import { describe, expect, it } from 'vitest'
import { splitSummaryKind } from './summaryKind'

describe('splitSummaryKind', () => {
  it('takes the kind off the first line and keeps the rest', () => {
    expect(splitSummaryKind('Typ: Föreläsning\n\n## Ämne\nFotosyntes')).toEqual({
      kind: 'Föreläsning',
      markdown: '## Ämne\nFotosyntes'
    })
  })

  it('accepts the line dressed up in Markdown and with Windows line breaks', () => {
    expect(splitSummaryKind('\r\n**Typ:** Möte med beslut\r\n\r\n## Beslut')).toEqual({
      kind: 'Möte med beslut',
      markdown: '## Beslut'
    })
    expect(splitSummaryKind('# Typ: Intervju.\nText').kind).toBe('Intervju')
    expect(splitSummaryKind('Typ: **Föreläsning**\nText').kind).toBe('Föreläsning')
    expect(splitSummaryKind('*Typ:* Samtal\nText').kind).toBe('Samtal')
    expect(splitSummaryKind('- Typ: Idémöte\nText').kind).toBe('Idémöte')
  })

  it('does not take a heading that ran onto the same line as part of the kind', () => {
    const answer = 'Typ: Föreläsning ## Ämne\nText'
    expect(splitSummaryKind(answer)).toEqual({ markdown: answer })
  })

  it('leaves an answer without the line as it was', () => {
    const answer = '## Sammanfattning\nTyp: Föreläsning står inte först'
    expect(splitSummaryKind(answer)).toEqual({ markdown: answer })
    expect(splitSummaryKind('')).toEqual({ markdown: '' })
  })

  it('does not treat a long sentence starting with Typ: as a kind', () => {
    const answer = `Typ: ${'x'.repeat(60)}\nText`
    expect(splitSummaryKind(answer)).toEqual({ markdown: answer })
  })
})
