import { beforeEach, afterAll, describe, it, expect, vi } from 'vitest'
import { app, clipboard, dialog } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import {
  asMarkdown,
  mergeSections,
  moveSection,
  splitSection,
  sectionsFrom,
  reanchor
} from '../shared/minutes'
import { openMinutes, rewriteMinutes, saveMinutes } from './minutes'
import {
  addSummary,
  createMeeting,
  deleteSummary,
  getMeeting,
  listSummaries,
  minutesPath,
  readTranscript,
  updateSummaryMarkdown,
  writeActionItems,
  writeTranscript
} from './storage'
import { readClaims } from './evidence'
import { askSummaryProvider } from './providers/summary'
import { copyProtocol, previewProtocol, exportProtocol } from './export'

vi.mock('electron', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'referat-edit-'))
  return {
    app: { getPath: () => dir },
    safeStorage: {},
    clipboard: { writeText: vi.fn() },
    dialog: { showSaveDialog: vi.fn() },
    BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }
  }
})
vi.mock('./providers/summary', () => ({ askSummaryProvider: vi.fn() }))
vi.mock('./settings', () => ({ getSummaryConfig: () => ({ backend: 'http', model: 'lokal' }) }))

const root = app.getPath('userData')
const secret = 'Privat bedömning om Lisa'
let id: string
let sid: string
const read = (): ReturnType<typeof openMinutes> => openMinutes(id, sid)
const transcript = {
  language: 'sv',
  text: 'Vi hyr. Bokslutet är klart.',
  segments: [
    { id: 'one', startSec: 0, endSec: 1, text: 'Vi hyr.' },
    { id: 'two', startSec: 2, endSec: 3, text: 'Bokslutet är klart.' }
  ]
}
beforeEach(() => {
  vi.clearAllMocks()
  id = createMeeting('Styrgrupp').id
  writeTranscript(id, transcript)
  const result = readClaims(
    id,
    transcript,
    '## Beslut\nVi hyr. [[beslut|citat|ok|1]]\n\n## Revision\nKlart. [[uppgift|referat|ok|2]]'
  )
  sid = addSummary(id, {
    templateId: 'protokoll',
    templateName: 'Protokoll',
    focus: '',
    ...result
  }).id
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('section edits', () => {
  it('starts without migrating the file, splits, moves and merges both private notes', () => {
    const [base] = read()
    expect(existsSync(minutesPath(id, sid))).toBe(false)
    const sections = base.sections
    sections[0].comment = secret
    const split = splitSection(sections, 0, sections[0].text.indexOf('Vi'), 'split')
    expect(split.map((s) => s.comment)).toEqual([secret, '', ''])
    split[1].comment = 'Notering'
    const merged = mergeSections(split, 0)
    expect(merged[0].comment).toBe(secret + '\n\nNotering')
    const saved = saveMinutes(id, sid, { base: base.id, sections: moveSection(merged, 0, 1) })
    const [current, previous] = read()
    expect(current).toEqual(saved)
    expect(previous.sections[0].comment).toBe('')
    expect(current.evidence?.claims.map((c) => c.segmentIds)).toEqual([['two'], ['one']])
    expect(current.sections[1].comment).toContain(secret)
    expect(JSON.stringify(getMeeting(id))).not.toContain(secret)
    expect(listSummaries(id)[0].markdown).toBe(asMarkdown(current.sections))
    deleteSummary(id, sid)
    expect(existsSync(minutesPath(id, sid))).toBe(false)
  })
  it('drops changed and duplicate references, restores a version and forks a full refresh', () => {
    const [base] = read()
    const text = asMarkdown(base.sections)
    const repeated = reanchor(text, base.evidence!, text + '\nVi hyr.')
    expect(repeated.map((c) => c.segmentIds)).toEqual([[], ['two'], []])
    const edited = saveMinutes(id, sid, {
      base: base.id,
      sections: sectionsFrom(text.replace('hyr', 'köper'))
    })
    expect(edited.evidence?.claims.map((c) => c.segmentIds)).toEqual([[], ['two']])
    expect(() => saveMinutes(id, sid, { base: base.id, sections: base.sections })).toThrow(
      'ändrats'
    )
    const restored = saveMinutes(id, sid, {
      base: edited.id,
      sections: base.sections,
      restore: base.id
    })
    expect(restored.evidence).toEqual(base.evidence)
    expect(read()[1].id).toBe(edited.id)
    updateSummaryMarkdown(id, sid, 'Ny text')
    expect(listSummaries(id).map((s) => s.markdown)).toEqual([text, 'Ny text'])
  })
  it('requires an explicit saved unlock before changing locked text', async () => {
    const [base] = read()
    base.sections[0].locked = true
    const locked = saveMinutes(id, sid, { base: base.id, sections: base.sections })
    const sections = locked.sections
    expect(splitSection(sections, 0, 9, 'b')).toBe(sections)
    expect(mergeSections(sections, 0)).toBe(sections)
    await expect(
      rewriteMinutes(id, sid, {
        base: locked.id,
        sectionId: sections[0].id,
        start: 0,
        end: 3,
        instruction: 'kortare'
      })
    ).rejects.toThrow()
    expect(askSummaryProvider).not.toHaveBeenCalled()
    const changed = { ...sections[0], locked: false, text: 'Byt' }
    expect(() => saveMinutes(id, sid, { base: locked.id, sections: [changed] })).toThrow('låsta')
    expect(() => saveMinutes(id, sid, { base: locked.id, sections: [sections[1]] })).toThrow(
      'låsta'
    )
    expect(() =>
      saveMinutes(id, sid, { base: locked.id, sections: [sections[0], changed] })
    ).toThrow()
    const open = saveMinutes(id, sid, {
      base: locked.id,
      sections: [{ ...sections[0], locked: false }, sections[1]]
    })
    expect(saveMinutes(id, sid, { base: open.id, sections: [changed] }).sections[0].text).toBe(
      'Byt'
    )
  })
  it('keeps an externally changed file as well as a recoverable copy of private edits', () => {
    const [base] = read()
    base.sections[0].comment = secret
    const current = saveMinutes(id, sid, { base: base.id, sections: base.sections })
    writeFileSync(join(root, 'meetings', id, listSummaries(id)[0].fileName), 'Rättat externt.')
    expect(() => saveMinutes(id, sid, { base: current.id, sections: base.sections })).toThrow(
      'ändrats'
    )
    const versions = read()
    expect(versions[0].sections[0].text).toBe('Rättat externt.')
    expect(versions[0].evidence).toBeUndefined()
    expect(versions[1].sections[0].comment).toBe(secret)
  })
  it('edits a legacy file without headings and bounds previous versions', () => {
    writeFileSync(join(root, 'meetings', id, 'protocol.md'), 'Gammal text.')
    sid = 'legacy'
    let [current] = read()
    for (let i = 0; i < 22; i++)
      current = saveMinutes(id, sid, { base: current.id, sections: sectionsFrom('Utgåva ' + i) })
    expect(read()).toHaveLength(21)
    expect(read()[0].sections[0].text).toBe('Utgåva 21')
    expect(listSummaries(id).find((s) => s.id === sid)?.manual).toBe(true)
  })
})

describe('targeted AI proposals', () => {
  it('sends only the selected minutes text with the instruction and transcript, stages new references until save', async () => {
    const [base] = read()
    base.sections[1].comment = secret
    const saved = saveMinutes(id, sid, { base: base.id, sections: base.sections })
    const s = saved.sections[1]
    vi.mocked(askSummaryProvider).mockResolvedValueOnce(
      'Revisionen är klar. [[uppgift|referat|ok|2]]'
    )
    const start = s.text.indexOf('Klart')
    const proposal = await rewriteMinutes(id, sid, {
      base: saved.id,
      sectionId: s.id,
      start,
      end: s.text.length,
      instruction: 'Nämn revisionen'
    })
    const [prompt, config] = vi.mocked(askSummaryProvider).mock.calls[0]
    expect(prompt).not.toContain(secret)
    expect(prompt).not.toContain('## Beslut')
    expect(prompt).toContain('Nämn revisionen')
    expect(prompt).toContain('Markerad text:\nKlart.')
    expect(prompt).toContain('[2] Bokslutet är klart.')
    expect(config.model).toBe('lokal')
    expect(read()[0]).toEqual(saved)
    expect(proposal.text).toBe('Revisionen är klar.')
    s.text = s.text.slice(0, start) + proposal.text
    const next = saveMinutes(id, sid, {
      base: saved.id,
      sections: saved.sections,
      proposal: proposal.id
    })
    expect(next.evidence?.claims.map((c) => c.segmentIds)).toEqual([['one'], ['two']])
  })
  it('never applies a reference for a fragment to identical text elsewhere', async () => {
    const [base] = read()
    const section = base.sections[1]
    vi.mocked(askSummaryProvider).mockResolvedValueOnce('Vi hyr. [[uppgift|referat|ok|2]]')
    const proposal = await rewriteMinutes(id, sid, {
      base: base.id,
      sectionId: section.id,
      start: section.text.indexOf('Klart'),
      end: section.text.length - 1,
      instruction: 'Byt'
    })
    section.text = section.text.replace('Klart', proposal.text)
    const saved = saveMinutes(id, sid, {
      base: base.id,
      sections: base.sections,
      proposal: proposal.id
    })
    expect(saved.evidence?.claims.map((c) => c.segmentIds)).toEqual([['one'], []])
  })

  it('rejects a response after the transcript changed', async () => {
    const [base] = read()
    vi.mocked(askSummaryProvider).mockImplementationOnce(async () => {
      writeTranscript(id, { ...transcript, segments: readTranscript(id)!.segments.slice(1) })
      return 'Vi hyr.'
    })
    await expect(
      rewriteMinutes(id, sid, {
        base: base.id,
        sectionId: base.sections[0].id,
        start: 0,
        end: 4,
        instruction: 'Kortare'
      })
    ).rejects.toThrow('Transkriptet')
    expect(read()[0].id).toBe(base.id)
  })
})

describe('approved exports', () => {
  it('refuses stale previews and writes only the approved public text', async () => {
    const [base] = read()
    base.sections[0].comment = secret
    saveMinutes(id, sid, { base: base.id, sections: base.sections })
    const old = previewProtocol(id, sid)
    writeActionItems(id, [{ id: 'one', text: 'Ring', owner: 'Anna', due: '' }])
    expect(() => copyProtocol(id, sid, old)).toThrow('ändrats')
    await expect(exportProtocol(id, 'docx', sid, old)).rejects.toThrow('ändrats')
    expect(dialog.showSaveDialog).not.toHaveBeenCalled()
    expect(clipboard.writeText).not.toHaveBeenCalled()
    const content = previewProtocol(id, sid)
    expect(content.markdown).not.toContain(secret)
    expect(content.markdown).toContain('Ring — Anna')
    copyProtocol(id, sid, content)
    expect(clipboard.writeText).toHaveBeenCalledWith(content.markdown)
    const filePath = join(root, 'delat.md')
    vi.mocked(dialog.showSaveDialog).mockResolvedValueOnce({ canceled: false, filePath })
    await exportProtocol(id, 'md', sid, content)
    expect(readFileSync(filePath, 'utf8')).toBe(content.markdown)
    const word = join(root, 'delat.docx')
    vi.mocked(dialog.showSaveDialog).mockResolvedValueOnce({ canceled: false, filePath: word })
    await exportProtocol(id, 'docx', sid, content)
    expect(readFileSync(word).subarray(0, 2).toString()).toBe('PK')
  })
})
