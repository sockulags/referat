import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import { readClaims, revision } from './evidence'
import { saveAnswerAsSummary } from './questions'
import { parseActionItems, saveActionItems } from './actionItems'
import { playable, resolveClaim } from '../shared/evidence'
import { examples } from './evaluation/swedish'
import { app } from 'electron'
import { join } from 'node:path'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import type { Transcript } from '../shared/types'
import {
  addQuestion,
  addSummary,
  clearProject,
  createMeeting,
  deleteMeeting,
  deleteSummary,
  dismissSpeakerSuggestion,
  getMeeting,
  listMeetings,
  listSummaries,
  markQuestionSaved,
  readActionItems,
  readMeta,
  readQuestions,
  readTranscript,
  renameSpeaker,
  setMeetingProject,
  updateMeta,
  updateSummaryMarkdown,
  writeActionItems,
  writeTranscript
} from './storage'
import { saveDiarizationSettings } from './settings'
import {
  deleteAllSpeakerProfiles,
  listSpeakerProfiles,
  profilesWithEmbeddings,
  upsertProfile
} from './speakerProfiles'

// storage/settings/speakerProfiles all resolve their files via
// app.getPath('userData'); point that at a temp dir. safeStorage is imported
// by settings but never touched by these tests.
vi.mock('electron', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(join(tmpdir(), 'referat-storage-'))
  return {
    app: { getPath: (): string => dir },
    safeStorage: {
      isEncryptionAvailable: (): boolean => false,
      encryptString: (): Buffer => Buffer.alloc(0),
      decryptString: (): string => ''
    }
  }
})

const userData = app.getPath('userData')
// Must match the storage module's meeting id format.
const MEETING_ID = '20260101120000-test01'

function baseTranscript(): Transcript {
  return {
    language: 'sv',
    text: 'A B',
    segments: [
      { id: 'first', startSec: 0, endSec: 5, text: 'A', speaker: 'S1' },
      { id: 'second', startSec: 5, endSec: 10, text: 'B', speaker: 'S2' }
    ],
    speakers: { S1: 'Talare 1', S2: 'Talare 2' },
    speakerEmbeddings: { S1: [1, 0], S2: [0, 1] },
    speakerSuggestions: { S1: 'Anna', S2: 'Bertil' }
  }
}

function setRecognition(recognitionEnabled: boolean): void {
  saveDiarizationSettings({
    enabled: true,
    backend: 'server',
    baseUrl: 'http://localhost:8300',
    recognitionEnabled
  })
}

beforeEach(() => {
  rmSync(join(userData, 'meetings', MEETING_ID), { recursive: true, force: true })
  rmSync(join(userData, 'speaker-profiles.json'), { force: true })
  mkdirSync(join(userData, 'meetings', MEETING_ID), { recursive: true })
  writeTranscript(MEETING_ID, baseTranscript())
})

afterAll(() => {
  rmSync(userData, { recursive: true, force: true })
})

describe('action items', () => {
  it('tells "never extracted" apart from "none found"', () => {
    expect(readActionItems(MEETING_ID)).toBeUndefined()
    writeActionItems(MEETING_ID, [])
    expect(readActionItems(MEETING_ID)).toEqual([])
  })

  it('reads back what was written and drops malformed entries', () => {
    const item = { id: 'a1', text: 'Skicka kravlistan', owner: 'Anna', due: '', atSec: 790 }
    writeActionItems(MEETING_ID, [item])
    expect(readActionItems(MEETING_ID)).toEqual([item])

    writeFileSync(
      join(userData, 'meetings', MEETING_ID, 'action-items.json'),
      JSON.stringify([item, { id: 'a2', text: 'utan ägare' }])
    )
    expect(readActionItems(MEETING_ID)).toEqual([item])
  })
})

describe('questions', () => {
  it('appends to questions.json and reads the questions back, oldest first', () => {
    expect(readQuestions(MEETING_ID)).toEqual([])
    const first = addQuestion(MEETING_ID, 'Vad sa Anna?', 'Om budgeten (runt 1:20).')
    const second = addQuestion(MEETING_ID, 'Och sedan?', 'Inget mer.')
    expect(readQuestions(MEETING_ID)).toEqual([first, second])
    expect(first).toMatchObject({ question: 'Vad sa Anna?', answer: 'Om budgeten (runt 1:20).' })
    expect(existsSync(join(userData, 'meetings', MEETING_ID, 'questions.json'))).toBe(true)
  })

  it('marks the summary an answer was saved as', () => {
    const first = addQuestion(MEETING_ID, 'Vad sa Anna?', 'Om budgeten.')
    const second = addQuestion(MEETING_ID, 'Och sedan?', 'Inget mer.')
    expect(markQuestionSaved(MEETING_ID, first.id, 'sum1')).toEqual({ ...first, savedAs: 'sum1' })
    expect(readQuestions(MEETING_ID)).toEqual([{ ...first, savedAs: 'sum1' }, second])
    expect(markQuestionSaved(MEETING_ID, 'gone', 'sum2')).toBeUndefined()
  })

  it('drops entries that are not questions', () => {
    const kept = addQuestion(MEETING_ID, 'Vad sa Anna?', 'Om budgeten.')
    writeFileSync(
      join(userData, 'meetings', MEETING_ID, 'questions.json'),
      JSON.stringify([kept, { id: 'q2', question: 'utan svar' }, 'text'])
    )
    expect(readQuestions(MEETING_ID)).toEqual([kept])
  })
})

describe('speaker confirmation', () => {
  it('exposes active matches and enrollment hints without sending voice vectors or changing the transcript', () => {
    const { id } = createMeeting('Test')
    setRecognition(true)
    upsertProfile('Anna', [1, 0])
    writeTranscript(id, baseTranscript())
    const detail = getMeeting(id)!
    expect(detail.transcript?.speakerSuggestions).toEqual({ S1: 'Anna' })
    expect(detail.voiceProfileSpeakers).toEqual(['S1', 'S2'])
    expect(detail.transcript).not.toHaveProperty('speakerEmbeddings')
    expect(detail.transcriptRevision).toEqual(revision(baseTranscript()))
    setRecognition(false)
    expect(getMeeting(id)?.transcript?.speakerSuggestions).toBeUndefined()
    expect(getMeeting(id)?.voiceProfileSpeakers).toBeUndefined()
    expect(getMeeting(id)?.transcript).not.toHaveProperty('speakerEmbeddings')
    setRecognition(true)
    deleteAllSpeakerProfiles()
    expect(getMeeting(id)?.transcript?.speakerSuggestions).toBeUndefined()
    expect(readTranscript(id)).toEqual(baseTranscript())
    deleteMeeting(id)
  })
  it('checks the revision before replacing a newer name or updating a voice profile', () => {
    setRecognition(true)
    const previous = revision(baseTranscript())
    renameSpeaker(MEETING_ID, 'S1', 'Linnea Öst', previous)
    expect(() => renameSpeaker(MEETING_ID, 'S1', 'Linnea Ås', previous)).toThrow()
    expect(readTranscript(MEETING_ID)?.speakers?.S1).toBe('Linnea Öst')
    expect(listSpeakerProfiles().map((p) => p.name)).toEqual(['Linnea Öst'])
  })
  it('does not enroll an old embedding when speaker identification has been switched off', () => {
    saveDiarizationSettings({
      enabled: false,
      recognitionEnabled: true,
      backend: 'server',
      baseUrl: 'http://localhost:8300'
    })
    renameSpeaker(MEETING_ID, 'S1', 'Anna', revision(baseTranscript()))
    expect(listSpeakerProfiles()).toEqual([])
    expect(readTranscript(MEETING_ID)?.speakers?.S1).toBe('Anna')
  })
})

describe('renameSpeaker', () => {
  it('clears the suggestion for the renamed speaker and keeps the rest', () => {
    setRecognition(false)
    renameSpeaker(MEETING_ID, 'S1', 'Anna')
    const t = readTranscript(MEETING_ID)!
    expect(t.speakers).toEqual({ S1: 'Anna', S2: 'Talare 2' })
    expect(t.speakerSuggestions).toEqual({ S2: 'Bertil' })
  })

  it('enrolls a voice profile when recognition is enabled and an embedding exists', () => {
    setRecognition(true)
    renameSpeaker(MEETING_ID, 'S1', '  Anna  ')
    const profiles = listSpeakerProfiles()
    expect(profiles).toHaveLength(1)
    expect(profiles[0].name).toBe('Anna')
    expect(profiles[0].sampleCount).toBe(1)
    expect(profilesWithEmbeddings()[0].embedding).toEqual([1, 0])
  })

  it('does not enroll a profile when recognition is disabled', () => {
    setRecognition(false)
    renameSpeaker(MEETING_ID, 'S1', 'Anna')
    expect(listSpeakerProfiles()).toEqual([])
  })

  it('does not enroll a profile when the speaker has no embedding', () => {
    setRecognition(true)
    const t = baseTranscript()
    delete t.speakerEmbeddings
    writeTranscript(MEETING_ID, t)
    renameSpeaker(MEETING_ID, 'S1', 'Anna')
    expect(listSpeakerProfiles()).toEqual([])
    expect(readTranscript(MEETING_ID)!.speakers).toEqual({ S1: 'Anna', S2: 'Talare 2' })
  })

  it('reverting to the default name keeps the suggestion and enrolls nothing', () => {
    setRecognition(true)
    renameSpeaker(MEETING_ID, 'S1', '   ')
    const t = readTranscript(MEETING_ID)!
    expect(t.speakers).toEqual({ S1: 'Talare 1', S2: 'Talare 2' })
    expect(t.speakerSuggestions).toEqual({ S1: 'Anna', S2: 'Bertil' })
    expect(listSpeakerProfiles()).toEqual([])
  })

  it('is a no-op for an unknown speaker id', () => {
    setRecognition(true)
    renameSpeaker(MEETING_ID, 'S9', 'Anna')
    expect(readTranscript(MEETING_ID)).toEqual(baseTranscript())
    expect(listSpeakerProfiles()).toEqual([])
  })

  it('updates the same profile when the name is confirmed in a second meeting', () => {
    setRecognition(true)
    renameSpeaker(MEETING_ID, 'S1', 'Anna')
    // Same name renamed again (e.g. next meeting): running average, count 2.
    writeTranscript(MEETING_ID, baseTranscript())
    renameSpeaker(MEETING_ID, 'S1', 'Anna')
    const profiles = listSpeakerProfiles()
    expect(profiles).toHaveLength(1)
    expect(profiles[0].sampleCount).toBe(2)
  })
})

describe('dismissSpeakerSuggestion', () => {
  it('removes only the dismissed suggestion from transcript.json', () => {
    dismissSpeakerSuggestion(MEETING_ID, 'S1')
    const t = readTranscript(MEETING_ID)!
    expect(t.speakerSuggestions).toEqual({ S2: 'Bertil' })
    // Everything else is untouched.
    expect(t.speakers).toEqual({ S1: 'Talare 1', S2: 'Talare 2' })
    expect(t.speakerEmbeddings).toEqual({ S1: [1, 0], S2: [0, 1] })
  })

  it('drops the suggestions map entirely when the last one is dismissed', () => {
    dismissSpeakerSuggestion(MEETING_ID, 'S1')
    dismissSpeakerSuggestion(MEETING_ID, 'S2')
    expect(readTranscript(MEETING_ID)!).not.toHaveProperty('speakerSuggestions')
  })

  it('is a no-op when the suggestion or transcript is absent', () => {
    dismissSpeakerSuggestion(MEETING_ID, 'S9')
    expect(readTranscript(MEETING_ID)).toEqual(baseTranscript())
    // Missing meeting: must not throw.
    expect(() => dismissSpeakerSuggestion('20260101120000-none', 'S1')).not.toThrow()
  })
})

describe('summaries', () => {
  function add(templateName: string, focus = '', markdown = '# Text'): string {
    return addSummary(MEETING_ID, {
      templateId: 'protokoll',
      templateName,
      focus,
      markdown
    }).fileName
  }

  it('names the file after the template and the focus', () => {
    expect(add('Uppföljningsmejl')).toBe('protocol-uppfoljningsmejl.md')
    expect(add('Protokoll', 'bara upphandlingen av nytt system')).toBe(
      'protocol-protokoll-bara-upphandlingen-av.md'
    )
  })

  it('keeps two summaries from the same template apart', () => {
    expect(add('Protokoll')).toBe('protocol-protokoll.md')
    expect(add('Protokoll')).toBe('protocol-protokoll-2.md')
    expect(listSummaries(MEETING_ID)).toHaveLength(2)
  })

  it('reads back markdown, template and focus, oldest first', () => {
    add('Protokoll', '', '# Ett')
    add('Actionpunkter', 'budgeten', '# Två')
    const summaries = listSummaries(MEETING_ID)
    expect(summaries.map((s) => s.markdown)).toEqual(['# Ett', '# Två'])
    expect(summaries[1]).toMatchObject({ templateName: 'Actionpunkter', focus: 'budgeten' })
  })

  it('overwrites in place, keeping the file name and position', () => {
    add('Protokoll', '', '# Gammal')
    const second = add('Actionpunkter', '', '# Andra')
    const target = listSummaries(MEETING_ID)[0]
    updateSummaryMarkdown(MEETING_ID, target.id, '# Ny')
    const summaries = listSummaries(MEETING_ID)
    expect(summaries.map((s) => s.markdown)).toEqual(['# Ny', '# Andra'])
    expect(summaries[0].fileName).toBe(target.fileName)
    expect(summaries[1].fileName).toBe(second)
  })

  it('keeps the kind a summary was taken for, and the kind of its re-run', () => {
    const first = addSummary(MEETING_ID, {
      templateId: 'automatisk',
      templateName: 'Automatisk',
      focus: '',
      kind: 'Föreläsning',
      markdown: '# Ett'
    })
    add('Protokoll', '', '# Två')
    expect(listSummaries(MEETING_ID).map((s) => s.kind)).toEqual(['Föreläsning', undefined])

    updateSummaryMarkdown(MEETING_ID, first.id, '# Ny', 'Intervju')
    expect(listSummaries(MEETING_ID)[0]).toMatchObject({ kind: 'Intervju', markdown: '# Ny' })
    updateSummaryMarkdown(MEETING_ID, first.id, '# Utan typ')
    expect(listSummaries(MEETING_ID)[0]).not.toHaveProperty('kind')
  })

  it('shows a meeting recorded before templates existed as one summary', () => {
    writeFileSync(
      join(userData, 'meetings', MEETING_ID, 'protocol.md'),
      '# Gammalt protokoll',
      'utf-8'
    )
    const summaries = listSummaries(MEETING_ID)
    expect(summaries).toHaveLength(1)
    expect(summaries[0]).toMatchObject({
      fileName: 'protocol.md',
      templateName: 'Protokoll',
      markdown: '# Gammalt protokoll'
    })

    // Regenerating it upgrades the bare file to a real index entry, and does
    // not leave a second copy behind.
    updateSummaryMarkdown(MEETING_ID, summaries[0].id, '# Uppdaterat')
    const after = listSummaries(MEETING_ID)
    expect(after).toHaveLength(1)
    expect(after[0].markdown).toBe('# Uppdaterat')
    expect(after[0].fileName).toBe('protocol.md')
  })

  it('drops a summary whose file has been removed by hand', () => {
    const fileName = add('Protokoll')
    rmSync(join(userData, 'meetings', MEETING_ID, fileName))
    expect(listSummaries(MEETING_ID)).toEqual([])
  })

  it('deletes both the file and its index entry, leaving the rest', () => {
    const goneFile = add('Protokoll')
    const keep = addSummary(MEETING_ID, {
      templateId: 'sammandrag',
      templateName: 'Snabbt sammandrag',
      focus: '',
      markdown: '# Kvar'
    })
    deleteSummary(MEETING_ID, listSummaries(MEETING_ID)[0].id)

    expect(listSummaries(MEETING_ID).map((s) => s.id)).toEqual([keep.id])
    expect(existsSync(join(userData, 'meetings', MEETING_ID, goneFile))).toBe(false)
  })

  it('deletes a meeting recorded before templates existed', () => {
    const legacy = join(userData, 'meetings', MEETING_ID, 'protocol.md')
    writeFileSync(legacy, '# Gammalt protokoll', 'utf-8')
    deleteSummary(MEETING_ID, listSummaries(MEETING_ID)[0].id)

    expect(listSummaries(MEETING_ID)).toEqual([])
    expect(existsSync(legacy)).toBe(false)
  })

  it('is a no-op for a summary that is already gone', () => {
    add('Protokoll')
    expect(() => deleteSummary(MEETING_ID, 'finns-inte')).not.toThrow()
    expect(listSummaries(MEETING_ID)).toHaveLength(1)
  })
})

describe('meeting projects', () => {
  it('files a new meeting under its project, or none', () => {
    const inProject = createMeeting('Styrgrupp vecka 3', 'protokoll', 'p1')
    const loose = createMeeting('Fika')
    expect(readMeta(inProject.id)?.projectId).toBe('p1')
    expect(readMeta(loose.id)).not.toHaveProperty('projectId')
  })

  it('moves a meeting into a project and back out', () => {
    const m = createMeeting('Möte')
    setMeetingProject(m.id, 'p1')
    expect(readMeta(m.id)?.projectId).toBe('p1')
    setMeetingProject(m.id, null)
    expect(readMeta(m.id)).not.toHaveProperty('projectId')
    // Everything else in meta.json is left alone.
    expect(readMeta(m.id)?.title).toBe('Möte')
  })

  it('moves every meeting of a deleted project out, and only those', () => {
    const a = createMeeting('A', undefined, 'gone')
    const b = createMeeting('B', undefined, 'gone')
    const c = createMeeting('C', undefined, 'kept')
    clearProject('gone')
    expect(readMeta(a.id)).not.toHaveProperty('projectId')
    expect(readMeta(b.id)).not.toHaveProperty('projectId')
    expect(readMeta(c.id)?.projectId).toBe('kept')
  })
})

describe('meta cache', () => {
  it('hands out copies, so a caller mutating one cannot change the stored meta', () => {
    const m = createMeeting('Original')
    const copy = readMeta(m.id)!
    copy.title = 'Ändrad i minnet'
    expect(readMeta(m.id)?.title).toBe('Original')
  })

  it('serves updates and forgets deleted meetings', () => {
    const m = createMeeting('Före')
    updateMeta(m.id, { title: 'Efter' })
    expect(listMeetings().find((x) => x.id === m.id)?.title).toBe('Efter')
    deleteMeeting(m.id)
    expect(readMeta(m.id)).toBeNull()
    expect(listMeetings().some((x) => x.id === m.id)).toBe(false)
  })
})

describe('reviewing saved material', () => {
  const example = examples[1]
  const dir = join(userData, 'meetings', MEETING_ID)
  const source = (): ReturnType<typeof readClaims> =>
    readClaims(
      MEETING_ID,
      example.transcript,
      'Piloten flyttas till 19 juni. [[beslut|referat|ok|3,6]]'
    )
  beforeEach(() => {
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ ...example.meta, id: MEETING_ID }))
    writeTranscript(MEETING_ID, example.transcript)
  })

  it('uses the same evidence in history and saved answers even after deleting audio', () => {
    const audio = join(dir, 'audio.webm')
    writeFileSync(audio, 'fixture')
    const { markdown, evidence } = source()
    const q = addQuestion(MEETING_ID, 'När?', markdown, evidence)
    saveAnswerAsSummary(MEETING_ID, q.id)
    expect(readQuestions(MEETING_ID)[0].evidence).toEqual(evidence)
    expect(listSummaries(MEETING_ID)[0].evidence).toEqual(evidence)
    const segment = example.transcript.segments[2]
    expect(playable(getMeeting(MEETING_ID)!, segment)).toBe(true)
    rmSync(audio)
    const meeting = getMeeting(MEETING_ID)!
    expect(playable(meeting, segment)).toBe(false)
    expect(resolveClaim(meeting, evidence, evidence.claims[0]).excerpts).toHaveLength(2)
    rmSync(join(dir, 'transcript.json'))
    expect(resolveClaim(getMeeting(MEETING_ID)!, evidence, evidence.claims[0]).missing).toBe(2)
  })

  it('preserves the agenda version and its references when refreshing without the invitation', () => {
    const original = addSummary(MEETING_ID, {
      templateName: 'Protokoll',
      templateId: 'protokoll',
      focus: '',
      agendaUsed: true,
      ...source()
    })
    updateSummaryMarkdown(MEETING_ID, original.id, original.markdown, undefined, original.evidence)
    const saved = listSummaries(MEETING_ID)
    expect(saved).toHaveLength(2)
    expect(saved[0]).toMatchObject({ ...source(), agendaUsed: true })
    expect(saved[1].agendaUsed).toBeUndefined()
    expect(saved[1].id).not.toBe(original.id)
  })
  it('replaces generated references, but forks rather than overwriting a manual edit', () => {
    const original = addSummary(MEETING_ID, {
      templateName: 'Protokoll',
      templateId: 'protokoll',
      focus: '',
      ...source()
    })
    const revised = readClaims(
      MEETING_ID,
      example.transcript,
      'Nattdrift avslogs. [[avslag|referat|ok|1,2]]'
    )
    updateSummaryMarkdown(MEETING_ID, original.id, revised.markdown, undefined, revised.evidence)
    expect(listSummaries(MEETING_ID)).toMatchObject([revised])
    writeFileSync(join(dir, original.fileName), 'Min text')
    updateSummaryMarkdown(MEETING_ID, original.id, original.markdown, undefined, original.evidence)
    expect(listSummaries(MEETING_ID)).toMatchObject([
      { edited: true, markdown: 'Min text' },
      source()
    ])
  })

  it('keeps main-owned references when the owner is corrected and rejects renderer metadata', () => {
    const [item] = parseActionItems(
      '[{"text":"Rapport","owner":"Anna","sources":[4,5]}]',
      MEETING_ID,
      example.transcript
    )
    writeActionItems(MEETING_ID, [item])
    saveActionItems(MEETING_ID, [
      { ...item, owner: 'Anne Berg', evidence: { meetingId: 'wrong' }, atSec: 11 }
    ])
    const [saved] = readActionItems(MEETING_ID)!
    expect(saved).toMatchObject({ owner: 'Anne Berg', edited: true, evidence: item.evidence })
    expect(saved.atSec).toBeUndefined()
  })

  it('reads legacy files without writing, retains identity through rename and preserves the old protocol', () => {
    const path = join(dir, 'transcript.json')
    const legacy = {
      ...example.transcript,
      segments: example.transcript.segments.map((s) => ({ ...s, id: undefined, timed: undefined }))
    }
    writeFileSync(path, JSON.stringify(legacy))
    writeFileSync(join(dir, 'protocol.md'), 'Manuellt')
    const t = readTranscript(MEETING_ID)!
    expect(t.segments[0].id).toBeTruthy()
    expect(readTranscript(MEETING_ID)).toEqual(t)
    renameSpeaker(MEETING_ID, 'A', 'Ann')
    const next = readTranscript(MEETING_ID)!
    expect(next.segments[0].id).toBe(t.segments[0].id)
    expect(revision(next)).not.toBe(revision(t))
    const { markdown, evidence } = readClaims(MEETING_ID, next, 'Rapport [[uppgift|referat|ok|4]]')
    updateSummaryMarkdown(MEETING_ID, 'legacy', markdown, undefined, evidence)
    expect(listSummaries(MEETING_ID)).toMatchObject([
      { markdown: 'Manuellt' },
      { markdown, evidence }
    ])
  })
})
