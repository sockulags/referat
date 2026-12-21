import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { Transcript } from '../shared/types'

// The pipeline only orchestrates: storage, settings and providers are replaced
// so the test sees the order in which it calls them.
vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  app: { getPath: () => '' }
}))

const meta: { id: string; status: string; durationSec: number; warning?: { message: string } } = {
  id: 'm1',
  status: 'recorded',
  durationSec: 60
}
let transcript: Transcript | undefined
let summaries: { id: string; templateId: string; focus: string }[] = []
const metaUpdates: Record<string, unknown>[] = []

vi.mock('./storage', () => ({
  addSummary: vi.fn(),
  audioSegmentPaths: () => ['a.webm', 'b.webm'],
  hasTranscript: () => transcript !== undefined,
  listMeetings: () => [],
  listSummaries: () => summaries,
  readLevelEnvelope: () => undefined,
  readMeta: () => meta,
  readTranscript: () => transcript,
  updateMeta: (_id: string, patch: Record<string, unknown>) => {
    metaUpdates.push(patch)
    return meta
  },
  updateSummaryMarkdown: vi.fn(),
  writeTranscript: (_id: string, next: Transcript) => {
    transcript = next
  }
}))

const { summaryAgenda, waitForAutomaticAgenda, requests } = vi.hoisted(() => ({
  summaryAgenda: vi.fn(),
  waitForAutomaticAgenda: vi.fn(),
  requests: vi.fn()
}))
vi.mock('./invitations', () => ({ summaryAgenda, waitForAutomaticAgenda }))

let templateId = 't'

const diarizationConfig = {
  enabled: true,
  backend: 'built-in',
  baseUrl: '',
  recognitionEnabled: false
}

vi.mock('./settings', () => ({
  getDiarizationConfig: () => diarizationConfig,
  getSummaryConfig: () => ({}),
  getSummaryTemplate: () => ({ id: templateId, name: 'Mall', promptTemplate: '{{transkript}}' }),
  getTranscriptionConfig: () => ({}),
  getUserName: () => ''
}))

vi.mock('./glossary', () => ({
  applyGlossary: (t: Transcript) => ({ transcript: t, hits: 0 }),
  glossaryPromptBlock: () => '',
  termsForProject: () => []
}))

vi.mock('./projects', () => ({ getProject: () => undefined, projectPromptBlock: () => '' }))
vi.mock('./speakerProfiles', () => ({ profilesWithEmbeddings: () => [], upsertProfile: vi.fn() }))
vi.mock('./projectSummary', () => ({
  addProjectSummary: vi.fn(),
  buildProjectInput: vi.fn(),
  PROJECT_OVERVIEW_PROMPT: ''
}))

const transcribe = vi.fn()
const diarize = vi.fn()
vi.mock('./providers/transcription', () => ({ transcribe: (...a: unknown[]) => transcribe(...a) }))
vi.mock('./providers/diarization', () => ({ diarize: (...a: unknown[]) => diarize(...a) }))
let summaryAnswer = '# Protokoll'
/** How the model answers the correction: by default every line, capitalized. */
let correctionAnswer = (lines: string): string =>
  lines.replace(/\] (\p{L})/gu, (_m, first: string) => `] ${first.toUpperCase()}`)
const correctionCalls = vi.fn()
vi.mock('./providers/summary', () => ({
  summarize: async (text: string, _config: unknown, request: { promptTemplate: string }) => {
    requests(request)
    if (!request.promptTemplate.startsWith('Du rättar')) return summaryAnswer
    correctionCalls(text)
    return correctionAnswer(text)
  }
}))
const extractActionItems = vi.fn()
let actionItemsStored = false
vi.mock('./actionItems', () => ({
  extractActionItems: (...a: unknown[]) => extractActionItems(...a),
  needsActionItems: () => !actionItemsStored
}))

const { enqueue, generateSummary } = await import('./pipeline')
const { addSummary, updateSummaryMarkdown } = await import('./storage')

const fresh: Transcript = {
  language: 'sv',
  text: 'hej då',
  segments: [
    { startSec: 0, endSec: 2, text: 'hej' },
    { startSec: 2, endSec: 4, text: 'då' }
  ]
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (v: T) => void
  reject: (e: unknown) => void
} {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const finalStatus = (): unknown =>
  [...metaUpdates].reverse().find((patch) => patch.status === 'done' || patch.status === 'error')

beforeEach(() => {
  meta.status = 'recorded'
  transcript = undefined
  metaUpdates.length = 0
  diarizationConfig.enabled = true
  transcribe.mockReset()
  diarize.mockReset()
  extractActionItems.mockReset()
  extractActionItems.mockResolvedValue([])
  actionItemsStored = false
  summaryAnswer = '# Protokoll'
  correctionAnswer = (lines) =>
    lines.replace(/\] (\p{L})/gu, (_m, first: string) => `] ${first.toUpperCase()}`)
  correctionCalls.mockClear()
  requests.mockClear()
  summaryAgenda.mockReset()
  waitForAutomaticAgenda.mockReset()
  delete meta.warning
  templateId = 't'
  summaries = []
  vi.mocked(addSummary).mockClear()
  vi.mocked(updateSummaryMarkdown).mockClear()
})

describe('agenda in summary jobs', () => {
  it('only supplies approved background to the first summary, never to correction or actions', async () => {
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)
    summaryAgenda.mockReturnValue('Planering i maj')
    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toMatchObject({ status: 'done' }))
    expect(waitForAutomaticAgenda).toHaveBeenCalledWith('m1')
    expect(requests.mock.calls.map(([r]) => r.agenda)).toEqual([undefined, 'Planering i maj'])
    expect(JSON.stringify(extractActionItems.mock.calls)).not.toContain('Planering i maj')
    expect(addSummary).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({ agendaUsed: true, markdown: '# Protokoll' })
    )
  })
  it('never replays calendar consent on a full retry', async () => {
    meta.status = 'error'
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)
    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toMatchObject({ status: 'done' }))
    expect(summaryAgenda).not.toHaveBeenCalled()
    expect(vi.mocked(addSummary).mock.calls[0][1].agendaUsed).toBeUndefined()
  })
  it('keeps an update independent of the previous agenda choice', async () => {
    transcript = { ...fresh, corrected: true }
    const saved = { id: 'old', templateId: 't', focus: '', evidence: {}, agendaUsed: true }
    const updated = { ...saved, id: 'new', agendaUsed: false }
    summaries = [saved, updated]
    enqueue('m1', 'summarize')
    await vi.waitFor(() => expect(finalStatus()).toMatchObject({ status: 'done' }))
    expect(summaryAgenda).not.toHaveBeenCalled()
    expect(vi.mocked(updateSummaryMarkdown).mock.calls.map((call) => call[1])).toEqual(['new'])
  })
  it('only adds one ordinary copy for identical protected versions', async () => {
    transcript = { ...fresh, corrected: true }
    const saved = { id: 'old', templateId: 't', focus: '', evidence: {}, agendaUsed: true }
    const second = { ...saved, id: 'next' }
    summaries = [saved, second]
    enqueue('m1', 'summarize')
    await vi.waitFor(() => expect(finalStatus()).toMatchObject({ status: 'done' }))
    expect(summaryAgenda).not.toHaveBeenCalled()
    expect(updateSummaryMarkdown).toHaveBeenCalledTimes(1)
  })
  it('warns without sending the manual request if the approval is stale', async () => {
    transcript = fresh
    generateSummary('m1', 't', '', 'expired')
    await vi.waitFor(() => expect(finalStatus()).toMatchObject({ status: 'done' }))
    expect(summaryAgenda).toHaveBeenCalledWith('m1', expect.any(String), 'expired')
    expect(requests).not.toHaveBeenCalled()
    expect(addSummary).not.toHaveBeenCalled()
    expect(JSON.stringify(metaUpdates)).toContain('Dagordningen eller AI-tjänsten har ändrats')
  })
  it('distinguishes queued jobs with the same template and focus but different agenda choices', async () => {
    transcript = fresh
    summaryAgenda.mockReturnValue('Planering i maj')
    generateSummary('m1', 't', '')
    generateSummary('m1', 't', '', 'approved')
    await vi.waitFor(() => expect(addSummary).toHaveBeenCalledTimes(2))
    expect(requests.mock.calls.map(([r]) => r.agenda)).toEqual([undefined, 'Planering i maj'])
    expect(vi.mocked(addSummary).mock.calls.map(([, s]) => s.agendaUsed)).toEqual([undefined, true])
  })
})

describe('pipeline diarization', () => {
  it('starts diarization while transcription is still running', async () => {
    const transcription = deferred<Transcript>()
    transcribe.mockReturnValue(transcription.promise)
    diarize.mockResolvedValue({
      turns: [
        { startSec: 0, endSec: 2, speaker: 'S1' },
        { startSec: 2, endSec: 4, speaker: 'S2' }
      ]
    })

    enqueue('m1')
    await vi.waitFor(() => expect(transcribe).toHaveBeenCalled())
    expect(diarize).toHaveBeenCalledWith(['a.webm', 'b.webm'], diarizationConfig)

    transcription.resolve(fresh)
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(transcript?.segments.map((s) => s.speaker)).toEqual(['S1', 'S2'])
  })

  it('reports the transcription failure and swallows the abandoned diarization', async () => {
    transcribe.mockRejectedValue(new Error('transcriber down'))
    const diarization = deferred<never>()
    diarize.mockReturnValue(diarization.promise)

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toMatchObject({ status: 'error' }))
    // Rejecting after the job ended must not surface as an unhandled rejection,
    // which vitest would report as a failure.
    diarization.reject(new Error('diarizer down'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(finalStatus()).toMatchObject({ error: { failedStep: 'transcribe' } })
  })

  it('turns a diarization failure into a warning and still finishes', async () => {
    transcribe.mockResolvedValue(fresh)
    diarize.mockRejectedValue(new Error('diarizer down'))

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(metaUpdates.some((patch) => patch.warning)).toBe(true)
  })

  it('corrects a new transcript before the summary is written', async () => {
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(correctionCalls).toHaveBeenCalledWith('[1] hej\n[2] då')
    expect(transcript).toMatchObject({ corrected: true, text: 'Hej Då' })
    expect(transcript!.segments.map((s) => [s.text, s.originalText, s.startSec])).toEqual([
      ['Hej', 'hej', 0],
      ['Då', 'då', 2]
    ])
    expect(metaUpdates.some((patch) => patch.warning)).toBe(false)
  })

  it('summarizes the uncorrected transcript, with a warning, when the correction does not fit', async () => {
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)
    correctionAnswer = () => '[1] Hej då'

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(transcript).not.toHaveProperty('corrected')
    expect(transcript!.segments.map((s) => s.text)).toEqual(['hej', 'då'])
    const warning = metaUpdates.find((patch) => patch.warning)?.warning as { message: string }
    expect(warning.message).toMatch(/^Rättningen hoppades över/)
    expect(addSummary).toHaveBeenCalled()
  })

  it('clears a skipped-correction warning once a later correction works', async () => {
    diarizationConfig.enabled = false
    transcript = { ...fresh }
    meta.warning = { message: 'Rättningen hoppades över: modellen gav ett tomt svar' }

    enqueue('m1', 'summarize')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(transcript).toMatchObject({ corrected: true })
    expect(metaUpdates).toContainEqual({ warning: undefined })
  })

  it('does not correct a transcript again when the summary is redone', async () => {
    diarizationConfig.enabled = false
    transcript = { ...fresh, corrected: true }

    enqueue('m1', 'summarize')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(correctionCalls).not.toHaveBeenCalled()
  })

  it('leaves an answer saved from Fråga as it is when the summaries are redone', async () => {
    diarizationConfig.enabled = false
    transcript = { ...fresh, corrected: true }
    summaries = [
      { id: 's1', templateId: 't', focus: '' },
      { id: 'a1', templateId: 'fraga', focus: '' }
    ]

    enqueue('m1', 'summarize')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(vi.mocked(updateSummaryMarkdown).mock.calls.map((call) => call[1])).toEqual(['s1'])
    expect(addSummary).not.toHaveBeenCalled()
  })

  it('makes a summary when the only ones left are saved answers', async () => {
    diarizationConfig.enabled = false
    transcript = { ...fresh, corrected: true }
    summaries = [{ id: 'a1', templateId: 'fraga', focus: '' }]

    enqueue('m1', 'summarize')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(updateSummaryMarkdown).not.toHaveBeenCalled()
    expect(addSummary).toHaveBeenCalled()
  })

  it('takes the action items from a new transcript', async () => {
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(extractActionItems).toHaveBeenCalledWith('m1')
  })

  it('stores the kind Automatisk names on the summary, not in its text', async () => {
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)
    templateId = 'automatisk'
    summaryAnswer = 'Typ: Föreläsning\n\n## Ämne\nFotosyntes'

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(addSummary).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({ kind: 'Föreläsning', markdown: '## Ämne\nFotosyntes' })
    )
  })

  it('leaves a Typ: line from another template in the text', async () => {
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)
    summaryAnswer = 'Typ: Kundmöte\n\nText'

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(addSummary).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({ kind: undefined, markdown: 'Typ: Kundmöte\n\nText' })
    )
  })

  it('keeps the action items there are when the summary is redone', async () => {
    diarizationConfig.enabled = false
    transcript = fresh
    actionItemsStored = true

    enqueue('m1', 'summarize')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(extractActionItems).not.toHaveBeenCalled()
  })

  it('turns an action item failure into a warning and still finishes', async () => {
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)
    extractActionItems.mockRejectedValue(new Error('model confused'))

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(metaUpdates).toContainEqual({
      warning: expect.objectContaining({ message: expect.stringContaining('Actionpunkterna') })
    })
  })

  it('does not call the diarizer when diarization is off', async () => {
    diarizationConfig.enabled = false
    transcribe.mockResolvedValue(fresh)

    enqueue('m1')
    await vi.waitFor(() => expect(finalStatus()).toEqual({ status: 'done', error: undefined }))
    expect(diarize).not.toHaveBeenCalled()
  })
})
