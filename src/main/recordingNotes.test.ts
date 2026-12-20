import { afterAll, describe, expect, it, vi } from 'vitest'
import { app } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canPlayNote, nearbySpeech, noteExcerpt } from '../shared/recordingNotes'
import {
  addRecordingNote,
  deleteRecordingNote,
  listRecordingNotes,
  setNoteExcerpt
} from './recordingNotes'
import {
  addSummary,
  appendAudioChunk,
  cancelRecording,
  createMeeting,
  deleteMeeting,
  finishRecording,
  getMeeting,
  listMeetings,
  recordingNotesPath,
  writeTranscript
} from './storage'
import { searchMeetings } from './search'
import { openMinutes, saveMinutes } from './minutes'
import { previewProtocol } from './export'

vi.mock('electron', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'referat-notes-'))
  return {
    app: { getPath: () => dir },
    safeStorage: {},
    clipboard: {},
    dialog: {},
    BrowserWindow: {}
  }
})

const root = app.getPath('userData')
afterAll(() => rmSync(root, { recursive: true, force: true }))
const privateText = 'Stäm av arvodesfrågan enskilt'
const quote = 'Vi väljer tisdag.'
const turn = { id: 'first', timed: true, text: quote, startSec: 1, endSec: 5 }
const transcript = {
  language: 'sv',
  text: quote,
  segments: [turn, { ...turn, id: 'later', text: 'Mer', startSec: 45, endSec: 50 }]
}

describe('private recording notes', () => {
  it('keeps marks independent of public meeting reads and filters, even with no transcript', async () => {
    const { id } = createMeeting('Projekt')
    const summary = addSummary(id, {
      templateId: 'protokoll',
      templateName: 'Protokoll',
      markdown: 'Original',
      focus: ''
    })
    expect(listRecordingNotes(id)).toEqual([])
    expect(existsSync(recordingNotesPath(id))).toBe(false)
    const a = addRecordingNote(id, 2.4, '')
    const b = addRecordingNote(id, 2.4, privateText)
    expect(a.id).not.toBe(b.id)
    await appendAudioChunk(id, new ArrayBuffer(4))
    await appendAudioChunk(id, new ArrayBuffer(4), 1)
    await finishRecording(id, 9, [0, 2])
    expect(listRecordingNotes(id)).toEqual([a, b])
    const meeting = getMeeting(id)!
    expect(meeting.recordingStartsSec).toEqual([0, 2])
    expect(canPlayNote(meeting, b)).toBe(true)
    expect(JSON.stringify([meeting, listMeetings(), openMinutes(id, summary.id)])).not.toContain(
      privateText
    )
    expect(searchMeetings('arvodesfrågan', { projectId: 'all', sinceDays: null })).toEqual([])
    expect(previewProtocol(id, summary.id).markdown).toBe('Original')
    expect(() => addRecordingNote(id, 5, 'sent')).toThrow()
    rmSync(join(root, 'meetings', id, 'audio-1.webm'))
    expect(canPlayNote(getMeeting(id)!, b)).toBe(false)
    expect(listRecordingNotes(id)[1].text).toBe(privateText)
    deleteRecordingNote(id, a.id)
    expect(listRecordingNotes(id)).toEqual([b])
    deleteMeeting(id)
    expect(existsSync(recordingNotesPath(id))).toBe(false)
  })

  it('removes notes on cancellation and rejects invalid or late writes', async () => {
    const { id } = createMeeting('Avbrutet')
    for (const n of [-1, NaN, Infinity]) expect(() => addRecordingNote(id, n, '')).toThrow()
    expect(() => addRecordingNote(id, 0, 'a'.repeat(501))).toThrow()
    addRecordingNote(id, 0, '')
    await cancelRecording(id)
    expect(() => addRecordingNote(id, 2, 'sent')).toThrow()
    expect(existsSync(recordingNotesPath(id))).toBe(false)
  })

  it('does not silently overwrite damaged notes or include their contents in an error', async () => {
    const { id } = createMeeting('Skadat')
    const file = recordingNotesPath(id)
    writeFileSync(file, privateText)
    expect(() => addRecordingNote(id, 1, '')).toThrow('Anteckningarna kunde inte läsas.')
    expect(readFileSync(file, 'utf8')).toBe(privateText)
    expect(getMeeting(id)?.title).toBe('Skadat')
    await cancelRecording(id)
  })

  it('offers at most five local timed turns and never guesses from untimed text', () => {
    expect(nearbySpeech(undefined, 4)).toEqual([])
    const segments = [
      { ...turn, timed: false },
      { ...turn, endSec: 2000 },
      { ...turn, startSec: NaN },
      ...Array.from({ length: 10 }, (_, i) => ({
        ...turn,
        id: String(i),
        startSec: 2 * i,
        endSec: 2 * i + 1
      }))
    ]
    expect(nearbySpeech({ ...transcript, segments }, 10).map((s) => s.id)).toEqual([
      '3',
      '4',
      '5',
      '6',
      '7'
    ])
    expect(nearbySpeech(transcript, 2)).toEqual([turn])
  })

  it('saves a nearby address, keeps the original and refuses stale or distant excerpts', async () => {
    const { id } = createMeeting('Korrigering')
    const note = addRecordingNote(id, 4, privateText)
    await finishRecording(id, 51)
    writeTranscript(id, transcript)
    const meeting = getMeeting(id)!
    const rev = meeting.transcriptRevision
    expect(() => setNoteExcerpt(id, note.id, 'later', rev)).toThrow()
    const extended = setNoteExcerpt(id, note.id, 'first', rev)
    expect(noteExcerpt(meeting, extended)?.text).toBe(quote)
    expect(readFileSync(recordingNotesPath(id), 'utf8')).not.toContain(quote)
    writeTranscript(id, { ...transcript, segments: [{ ...turn, text: 'Vi väljer fredag.' }] })
    expect(noteExcerpt(getMeeting(id)!, extended)).toBeUndefined()
    expect(() => setNoteExcerpt(id, note.id, 'first', rev)).toThrow()
    expect(setNoteExcerpt(id, note.id, null, undefined)).toEqual(note)
    deleteRecordingNote(id, note.id)
    expect(existsSync(recordingNotesPath(id))).toBe(false)
  })

  it('validates explicit excerpt insertion against the selected turn and exact wording', async () => {
    const { id } = createMeeting('Årsmötet')
    const note = addRecordingNote(id, 4, privateText)
    await finishRecording(id, 51)
    writeTranscript(id, transcript)
    setNoteExcerpt(id, note.id, 'first', getMeeting(id)!.transcriptRevision)
    const summary = addSummary(id, {
      templateId: 'protokoll',
      templateName: 'Protokoll',
      markdown: '## Möte',
      focus: ''
    })
    const [base] = openMinutes(id, summary.id)
    base.sections[0].text += '\n> ' + quote + '\n> Mer'
    const saved = saveMinutes(id, summary.id, {
      base: base.id,
      sections: base.sections,
      quoteIds: ['first', 'later']
    })
    expect(saved.evidence?.claims.filter((c) => c.segmentIds.length)).toEqual([
      { line: 1, kind: 'uppgift', form: 'citat', segmentIds: ['first'], invalid: 0 }
    ])
    const shared = previewProtocol(id, summary.id)
    expect(shared.markdown).toContain(quote)
    expect(shared.markdown).not.toContain(privateText)
    saved.sections[0].text = '> Vi väljer måndag.'
    const changed = saveMinutes(id, summary.id, {
      base: saved.id,
      sections: saved.sections,
      quoteIds: ['first']
    })
    expect(changed.evidence?.claims[0].segmentIds).toEqual([])
  })
})
