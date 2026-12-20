import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { importDestinations, importRoutes, type ImportOptions } from '../shared/mediaImport'
import { getSettings, saveSummarySettings } from './settings'
import { createProject, deleteProject } from './projects'
import {
  beginImport,
  cancelImport,
  clearInterruptedImports,
  finishImport,
  writeImportSegment
} from './mediaImport'
import {
  audioSegmentPaths,
  deleteMeeting,
  getMeeting,
  isRecordingActive,
  listMeetings,
  meetingsDir,
  readMeta,
  updateMeta
} from './storage'
import { recoverPipeline, retryPipeline } from './pipeline'

vi.mock('electron', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'referat-import-'))
  return {
    app: { getPath: () => dir },
    safeStorage: {},
    BrowserWindow: { getAllWindows: () => [] }
  }
})

const mocks = vi.hoisted(() => ({ transcribe: vi.fn(), summarize: vi.fn() }))
vi.mock('./providers/transcription', () => ({ transcribe: mocks.transcribe }))
vi.mock('./providers/diarization', () => ({ diarize: vi.fn() }))
vi.mock('./providers/summary', () => ({ summarize: mocks.summarize }))

const root = app.getPath('userData')
const defaults = getSettings()
const options: ImportOptions = {
  title: ' Intervju ',
  createdAt: '2026-03-19T13:45:00.000Z',
  projectId: '',
  templateId: 'protokoll',
  routes: importRoutes(defaults)
}
const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x88]).buffer
const transcript = {
  language: 'sv',
  text: 'Hej',
  segments: [{ text: 'Hej', startSec: 0, endSec: 1, timed: true }],
  corrected: true
}
const changeDestination = (): void =>
  saveSummarySettings({ ...defaults.summary, baseUrl: 'https://remote.example/v1' })

beforeEach(() => {
  for (const meta of listMeetings()) deleteMeeting(meta.id)
  saveSummarySettings(defaults.summary)
  mocks.transcribe.mockReset().mockResolvedValue(transcript)
  mocks.summarize.mockReset().mockResolvedValue('[]')
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

async function publish(): Promise<string> {
  const id = beginImport(options)
  await writeImportSegment(id, 0, bytes)
  await writeImportSegment(id, 600.064, bytes)
  finishImport(id, 624.25)
  return id
}

describe('local audio import', () => {
  it('hides staging from recovery and cancels in-flight writes without touching another meeting', async () => {
    const keep = await publish()
    const id = beginImport(options)
    expect(isRecordingActive()).toBe(false)
    expect(readMeta(id)).toBeNull()
    await writeImportSegment(id, 0, bytes)
    const second = writeImportSegment(id, 601, bytes)
    expect(() => finishImport(id, 650)).toThrow()
    await Promise.all([second, cancelImport(id)])
    await expect(writeImportSegment(id, 620, bytes)).rejects.toThrow()
    expect(() => finishImport(id, 650)).toThrow()
    await cancelImport(keep)
    expect(readdirSync(meetingsDir())).toEqual([keep])
  })

  it('cleans interrupted staging after restart without deleting other folders', async () => {
    const keep = await publish()
    const orphan = join(meetingsDir(), '.import-20261219120000-abc123')
    mkdirSync(orphan)
    writeFileSync(join(orphan, 'meta.json'), JSON.stringify({ id: keep, status: 'recorded' }))
    mkdirSync(join(meetingsDir(), '.import-personal'))
    clearInterruptedImports()
    expect(existsSync(orphan)).toBe(false)
    expect(listMeetings().map((m) => m.id)).toEqual([keep])
    expect(existsSync(join(meetingsDir(), '.import-personal'))).toBe(true)
  })

  it('rejects invalid metadata, wrong destinations and unavailable projects at publication', async () => {
    for (const patch of [
      { templateId: 'missing' },
      { createdAt: '2026-02-31T12:00:00Z' },
      { title: ' ' },
      { routes: 'wrong' },
      { projectId: 'unknown' }
    ]) {
      expect(() => beginImport({ ...options, ...patch })).toThrow()
    }
    const project = createProject('Uppföljning')
    const id = beginImport({ ...options, projectId: project.id })
    await writeImportSegment(id, 0, bytes)
    deleteProject(project.id)
    expect(() => finishImport(id, 12)).toThrow()
    await cancelImport(id)
    expect(listMeetings()).toEqual([])
  })

  it('rejects missing, unordered and malformed parts and prevents writing to arbitrary paths', async () => {
    const id = beginImport(options)
    await expect(writeImportSegment('../bad', 0, bytes)).rejects.toThrow()
    await expect(writeImportSegment(id, 4, bytes)).rejects.toThrow()
    await expect(writeImportSegment(id, 0, new ArrayBuffer(16))).rejects.toThrow()
    expect(() => finishImport(id, 10)).toThrow()
    await writeImportSegment(id, 0, bytes)
    await expect(writeImportSegment(id, 0, bytes)).rejects.toThrow()
    expect(() => finishImport(id, NaN)).toThrow()
    expect(() => finishImport(id, 0)).toThrow()
    rmSync(join(meetingsDir(), '.import-' + id, 'audio.webm'))
    expect(() => finishImport(id, 10)).toThrow()
    await cancelImport(id)
  })

  it('keeps global offsets through restart and retries transcription in place only once', async () => {
    const id = await publish()
    expect(() => finishImport(id, 625)).toThrow()
    expect(getMeeting(id)).toMatchObject({
      status: 'recorded',
      durationSec: 624.25,
      title: 'Intervju',
      createdAt: options.createdAt,
      audioSegments: 2
    })
    const meta = readFileSync(join(meetingsDir(), id, 'meta.json'), 'utf8')
    expect(meta).not.toContain('localhost')
    expect(meta).not.toContain(root)
    mocks.transcribe.mockRejectedValueOnce(new Error('offline'))
    recoverPipeline()
    await vi.waitFor(() => expect(readMeta(id)?.status).toBe('error'))
    retryPipeline(id)
    retryPipeline(id)
    await vi.waitFor(() => expect(readMeta(id)?.status).toBe('done'))
    expect(mocks.transcribe).toHaveBeenCalledTimes(2)
    expect(mocks.transcribe).toHaveBeenCalledWith(
      audioSegmentPaths(id),
      expect.anything(),
      624.25,
      expect.objectContaining({ recordingStartsSec: [0, 600.064] })
    )
    expect(listMeetings().map((m) => m.id)).toEqual([id])
    expect(getMeeting(id)?.summaries).toHaveLength(1)
  })

  it('never sends a partial meeting when a file vanishes before processing', async () => {
    const id = await publish()
    rmSync(audioSegmentPaths(id)[1])
    recoverPipeline()
    await vi.waitFor(() => expect(readMeta(id)?.status).toBe('error'))
    expect(getMeeting(id)?.audioSegments).toBe(0)
    expect(mocks.transcribe).not.toHaveBeenCalled()
  })

  it('blocks new recipients during conversion, queueing and between provider stages', async () => {
    const draft = beginImport(options)
    await writeImportSegment(draft, 0, bytes)
    const id = await publish()
    changeDestination()
    expect(() => finishImport(draft, 60)).toThrow()
    await cancelImport(draft)
    recoverPipeline()
    await vi.waitFor(() => expect(readMeta(id)?.status).toBe('error'))
    expect(mocks.transcribe).not.toHaveBeenCalled()
    saveSummarySettings(defaults.summary)
    mocks.transcribe.mockImplementationOnce(async () => {
      changeDestination()
      return transcript
    })
    updateMeta(id, { status: 'recorded' })
    recoverPipeline()
    await vi.waitFor(() => expect(readMeta(id)?.error?.failedStep).toBe('summarize'))
    expect(mocks.summarize).not.toHaveBeenCalled()
    saveSummarySettings(defaults.summary)
    retryPipeline(id)
    await vi.waitFor(() => expect(readMeta(id)?.status).toBe('done'))
    expect(mocks.transcribe).toHaveBeenCalledTimes(1)
  })

  it('describes the effective destinations without URL secrets or unused servers', () => {
    const config = getSettings()
    config.transcription.preset = 'built-in'
    config.diarization.enabled = true
    config.diarization.backend = 'server'
    config.diarization.baseUrl = 'http://127.0.0.1:8300'
    config.summary.baseUrl = 'https://user:token@private.example/secret?secret=42'
    const labels = importDestinations(config).flat().join(' ')
    expect(labels).toContain('På den här datorn')
    expect(labels).toContain('127.0.0.1:8300')
    expect(labels).toContain('private.example')
    expect(labels).not.toMatch(/token|secret|8310/)
    config.summary.backend = 'claude'
    expect(importDestinations(config).flat()).toContain('Claude')
    expect(importRoutes(config)).not.toContain('private.example')
    config.summary.backend = 'codex'
    expect(importDestinations(config).flat()).toContain('Codex')
  })
})
