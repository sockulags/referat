import { describe, expect, it, vi } from 'vitest'
import type { ActionItem, MeetingDetail } from '../shared/types'

vi.mock('electron', () => ({ dialog: {}, clipboard: {}, BrowserWindow: {} }))
vi.mock('./storage', () => ({}))

const {
  actionItemsAsList,
  actionItemsAsCsv,
  exportedMarkdown,
  followUpEmail,
  markdownToPlainText
} = await import('./export')

const items: ActionItem[] = [
  { id: 'a1', text: 'Skicka kravlistan', owner: 'Anna', due: '2026-10-17', atSec: 790 },
  { id: 'a2', text: 'Boka workshop; navigation', owner: '', due: '' },
  { id: 'a3', text: '   ', owner: 'Jonas', due: '' }
]

const meeting = {
  id: 'm1',
  title: 'Styrgrupp "intranät"',
  createdAt: '2026-10-10T08:00:00.000Z'
} as MeetingDetail

describe('actionItemsAsList', () => {
  it('writes one line per item with owner and date when there are any', () => {
    expect(actionItemsAsList(items, new Date(2026, 9, 17))).toBe(
      '- Skicka kravlistan — Anna (senast 17 okt)\n- Boka workshop; navigation'
    )
  })
})

describe('exportedMarkdown', () => {
  const now = new Date(2026, 9, 17)
  const summary = {
    id: 's1',
    fileName: 'protocol.md',
    templateId: 'protokoll',
    templateName: 'Protokoll',
    focus: '',
    createdAt: '',
    markdown: '## Sammanfattning\n\nText.\n'
  }
  const withItems = { ...meeting, actionItems: items }

  it('labels only agenda-backed exports even after replacing action items', () => {
    for (const detail of [meeting, withItems]) {
      expect(exportedMarkdown(detail, { ...summary, agendaUsed: true }, now)).toContain(
        'Dagordningen användes som bakgrund.'
      )
      expect(exportedMarkdown(detail, summary, now)).not.toContain('Dagordningen')
    }
  })

  it('adds the corrected action items to the protocol under their own heading', () => {
    expect(exportedMarkdown(withItems, summary, now)).toBe(
      '## Sammanfattning\n\nText.\n\n## Actionpunkter\n\n' +
        '- Skicka kravlistan — Anna (senast 17 okt)\n- Boka workshop; navigation\n'
    )
  })

  it('adds them to an Automatisk summary too, which does not write them either', () => {
    expect(exportedMarkdown(withItems, { ...summary, templateId: 'automatisk' }, now)).toContain(
      '## Actionpunkter\n\n- Skicka kravlistan'
    )
  })

  it('replaces legacy action sections only when the meeting has an authoritative list', () => {
    const old = { ...summary, markdown: '## Actionpunkter\n\n- Gammal punkt' }
    expect(exportedMarkdown(meeting, old, now)).toBe(old.markdown)
    expect(exportedMarkdown(withItems, old, now)).toBe(
      '## Actionpunkter\n\n' + actionItemsAsList(items, now) + '\n'
    )
    expect(exportedMarkdown({ ...meeting, actionItems: [] }, old, now)).not.toContain(
      'Gammal punkt'
    )
    const actions = {
      ...old,
      templateId: 'actionpunkter',
      markdown: old.markdown + '\n## Oklart ansvar\n- Gammal punkt\n## Övrigt\nBehåll.'
    }
    const shared = exportedMarkdown(withItems, actions, now)
    expect(shared).toContain('## Övrigt\nBehåll.')
    expect(shared).not.toContain('Gammal punkt')
    expect(shared.match(/Anna/g)).toHaveLength(1)
  })

  it('leaves other templates and meetings without items as they are', () => {
    expect(exportedMarkdown(withItems, { ...summary, templateId: 'uppfoljningsmejl' }, now)).toBe(
      summary.markdown
    )
    expect(exportedMarkdown({ ...meeting, actionItems: [] }, summary, now)).toBe(summary.markdown)
  })
})

describe('followUpEmail', () => {
  const now = new Date(2026, 9, 17)
  const mail = {
    id: 's2',
    fileName: 'protocol-uppfoljningsmejl.md',
    templateId: 'uppfoljningsmejl',
    templateName: 'Uppföljningsmejl',
    focus: '',
    createdAt: '',
    markdown: '**Ämne:** Kravlista och nästa steg\n\nHej!\n\nVi kom **överens** om avropet.'
  }

  it('takes the subject from the template and the action items after the text', () => {
    expect(followUpEmail({ ...meeting, actionItems: items }, mail, now)).toEqual({
      subject: 'Kravlista och nästa steg',
      body:
        'Hej!\n\nVi kom överens om avropet.\n\nActionpunkter:\n' +
        '- Skicka kravlistan — Anna (senast 17 okt)\n- Boka workshop; navigation'
    })
  })

  it('falls back to the meeting title and leaves out an empty list', () => {
    const plain = { ...mail, markdown: 'Hej!' }
    expect(followUpEmail({ ...meeting, actionItems: [] }, plain, now)).toEqual({
      subject: meeting.title,
      body: 'Hej!'
    })
  })
})

describe('markdownToPlainText', () => {
  it('drops heading marks, bold and code ticks but keeps lists', () => {
    expect(markdownToPlainText('## Rubrik\n\n- **Fet** och `kod`\n\n\n\nSlut')).toBe(
      'Rubrik\n\n- Fet och kod\n\nSlut'
    )
  })
})

describe('actionItemsAsCsv', () => {
  it('writes a header and one row per item, quoting what needs it', () => {
    const csv = actionItemsAsCsv(items, meeting)
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Uppgift;Ansvarig;Senast;Möte;Mötesdatum;Sades vid',
      'Skicka kravlistan;Anna;2026-10-17;"Styrgrupp ""intranät""";2026-10-10;13:10',
      '"Boka workshop; navigation";;;"Styrgrupp ""intranät""";2026-10-10;',
      ''
    ])
  })
})
