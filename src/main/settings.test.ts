import { afterAll, describe, expect, it, vi } from 'vitest'
import { app } from 'electron'
import { join } from 'node:path'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import {
  getSettings,
  saveGeneralSettings,
  getSummaryConfig,
  getTranscriptionConfig,
  saveDictationSettings,
  mergeImportedDictation,
  recordViskaImport,
  saveSummarySettings,
  saveTranscriptionSettings
} from './settings'
import { DEFAULT_PROMPT_TEMPLATE } from './summaryTemplates'

vi.mock('electron', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(join(tmpdir(), 'referat-settings-'))
  return {
    app: { getPath: (): string => dir },
    safeStorage: {
      isEncryptionAvailable: (): boolean => true,
      encryptString: (plain: string): Buffer => Buffer.from(`encrypted:${plain}`),
      decryptString: (value: Buffer): string => value.toString().replace(/^encrypted:/, '')
    }
  }
})

const userData = app.getPath('userData')

afterAll(() => {
  rmSync(userData, { recursive: true, force: true })
})

describe('summary backend settings', () => {
  it('migrates legacy HTTP settings and persists the Codex backend', () => {
    writeFileSync(
      join(userData, 'settings.json'),
      JSON.stringify({
        diarization: { enabled: true, recognitionEnabled: true },
        summary: {
          preset: 'openai',
          apiFlavor: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
          promptTemplate: 'Sammanfatta {{transcript}}'
        }
      })
    )

    expect(getSettings().summary).toMatchObject({
      preset: 'openai',
      backend: 'http',
      baseUrl: 'https://api.openai.com/v1',
      // The protocol was all 0.5 had, so new recordings keep starting with it.
      defaultTemplateId: 'protokoll'
    })

    saveSummarySettings({
      preset: 'codex',
      backend: 'codex',
      apiFlavor: 'openai-compatible',
      baseUrl: '',
      model: '',
      templates: getSettings().summary.templates,
      defaultTemplateId: 'sammandrag'
    })

    expect(getSettings().summary).toMatchObject({
      preset: 'codex',
      backend: 'codex',
      hasApiKey: false,
      defaultTemplateId: 'sammandrag'
    })
    expect(getSummaryConfig()).toMatchObject({
      backend: 'codex',
      apiKey: ''
    })
  })

  it('turns a hand-edited 0.5 prompt into the protocol template', () => {
    // The single promptTemplate is what 0.5 wrote; it must not be discarded.
    expect(getSettings().summary.templates.find((t) => t.id === 'protokoll')).toMatchObject({
      builtIn: true,
      promptTemplate: 'Sammanfatta {{transcript}}'
    })
    // The templates added in this version come along on the upgrade.
    expect(getSettings().summary.templates.map((t) => t.id)).toContain('uppfoljningsmejl')
  })

  it('keeps custom templates and restores a built-in the renderer dropped', () => {
    const custom = {
      id: 'egen-1',
      name: 'Egen mall',
      promptTemplate: 'Egen: {{transcript}}',
      builtIn: false
    }
    saveSummarySettings({
      preset: 'codex',
      backend: 'codex',
      apiFlavor: 'openai-compatible',
      baseUrl: '',
      model: '',
      templates: [custom],
      defaultTemplateId: 'egen-1'
    })

    const templates = getSettings().summary.templates
    expect(templates.filter((t) => t.builtIn).map((t) => t.id)).toContain('protokoll')
    expect(templates.at(-1)).toMatchObject(custom)
    expect(getSettings().summary.defaultTemplateId).toBe('egen-1')
  })

  it('gives an untouched old protocol prompt the current one, and keeps an edited one', () => {
    const save = (promptTemplate: string): void =>
      saveSummarySettings({
        preset: 'codex',
        backend: 'codex',
        apiFlavor: 'openai-compatible',
        baseUrl: '',
        model: '',
        templates: [{ id: 'protokoll', name: 'Protokoll', promptTemplate, builtIn: true }],
        defaultTemplateId: 'protokoll'
      })
    const protocol = (): string =>
      getSettings().summary.templates.find((t) => t.id === 'protokoll')!.promptTemplate

    save(DEFAULT_PROMPT_TEMPLATE)
    expect(protocol()).not.toContain('## Actionpunkter')
    expect(protocol()).toContain('## Öppna frågor')

    const edited = DEFAULT_PROMPT_TEMPLATE.replace('5–10 meningar', '3 meningar')
    save(edited)
    expect(protocol()).toBe(edited)
  })

  it('falls back to Automatisk when the default id no longer exists', () => {
    saveSummarySettings({
      preset: 'codex',
      backend: 'codex',
      apiFlavor: 'openai-compatible',
      baseUrl: '',
      model: '',
      templates: [],
      defaultTemplateId: 'borttagen'
    })
    expect(getSettings().summary.defaultTemplateId).toBe('automatisk')
  })

  it('has a text about the recording until the user changes or clears it', () => {
    expect(getSettings().consentMessage).toMatch(/spelas in med referat/)
    saveGeneralSettings({ consentMessage: '  Vi spelar in.  ' })
    expect(getSettings().consentMessage).toBe('Vi spelar in.')
    saveGeneralSettings({ consentMessage: '' })
    expect(getSettings().consentMessage).toBe('')
  })

  it('lets the engine pick the speech model until the user chooses one', () => {
    expect(getSettings().speechModel).toBe('auto')
    expect(getSettings().dictationBackend).toBe('faster-whisper')
    saveGeneralSettings({ dictationBackend: 'whisper.cpp' })
    expect(getSettings().dictationBackend).toBe('whisper.cpp')
    saveGeneralSettings({ dictationBackend: 'invalid' as never })
    expect(getSettings().dictationBackend).toBe('whisper.cpp')
    saveGeneralSettings({ dictationBackend: 'faster-whisper' })
    expect(getSettings().dictationBackend).toBe('faster-whisper')
    saveGeneralSettings({ speechModel: 'medium' })
    expect(getSettings().speechModel).toBe('medium')
    saveGeneralSettings({ speechModel: 'huge' as never })
    expect(getSettings().speechModel).toBe('medium')
    saveGeneralSettings({ speechModel: 'auto' })
  })

  it('keeps referat out of the background until the user turns it on', () => {
    expect(getSettings()).toMatchObject({ runInBackground: false, openAtLogin: false })
    saveGeneralSettings({ runInBackground: true, openAtLogin: true })
    expect(getSettings()).toMatchObject({ runInBackground: true, openAtLogin: true })
    saveGeneralSettings({ runInBackground: false, openAtLogin: false })
  })

  it('drops retired settings on save', () => {
    saveGeneralSettings({ userName: 'Lucas' })
    expect(getSettings()).not.toHaveProperty('diarization')
    expect(readFileSync(join(userData, 'settings.json'), 'utf8')).not.toContain('diarization')
  })
})

describe('agent preferences', () => {
  it('uses the summary settings by default, with separate overrides for rewriting', () => {
    const saved = getSettings().summary
    const summary = {
      ...saved,
      preset: 'codex' as const,
      backend: 'codex' as const,
      model: 'main',
      effort: 'high' as const
    }
    try {
      saveSummarySettings(summary)
      expect(getSummaryConfig('correction')).toMatchObject({ model: 'main', effort: 'high' })
      saveSummarySettings({ ...summary, correctionEffort: 'low' })
      expect(getSummaryConfig('correction')).toMatchObject({ model: 'main', effort: 'low' })
      saveSummarySettings({ ...summary, correctionModel: 'fast' })
      expect(getSummaryConfig('correction')).toMatchObject({ model: 'fast', effort: undefined })
      saveSummarySettings({ ...summary, correctionModel: 'fast', correctionEffort: 'low' })
      expect(getSummaryConfig()).toMatchObject({ model: 'main', effort: 'high' })
      expect(getSummaryConfig('correction')).toMatchObject({ model: 'fast', effort: 'low' })
      saveSummarySettings({
        ...getSettings().summary,
        backend: 'http',
        preset: 'custom',
        model: 'local'
      })
      expect(getSummaryConfig('correction')).toMatchObject({ model: 'local', effort: undefined })
    } finally {
      saveSummarySettings(saved)
    }
  })
})

describe('live transcription setting', () => {
  const openai = {
    preset: 'openai' as const,
    baseUrl: 'https://api.openai.com/v1',
    model: 'whisper-1',
    language: 'sv'
  }

  it('follows the transcriber until the user chooses, then keeps the choice', () => {
    saveTranscriptionSettings({ ...openai })
    expect(getSettings().transcription.live).toBeNull()
    expect(getTranscriptionConfig().live).toBe(false)

    saveTranscriptionSettings({ ...openai, live: true })
    expect(getSettings().transcription.live).toBe(true)
    expect(getTranscriptionConfig().live).toBe(true)

    // Onboarding and older callers send no live field: the choice survives.
    saveTranscriptionSettings({ ...openai })
    expect(getTranscriptionConfig().live).toBe(true)

    saveTranscriptionSettings({
      preset: 'built-in',
      baseUrl: 'http://127.0.0.1:8310/v1',
      model: 'KBLab/kb-whisper-small',
      language: 'sv',
      live: null
    })
    expect(getSettings().transcription.live).toBeNull()
    expect(getTranscriptionConfig().live).toBe(true)
    expect(
      JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf-8')).transcription
    ).not.toHaveProperty('live')
  })
})

describe('dictation settings', () => {
  it('is off until the user turns it on, with F9 and the automatic microphone', () => {
    expect(getSettings().dictation).toEqual({
      enabled: false,
      hotkey: 'f9',
      hotkeyMode: 'auto',
      microphone: '',
      avoidBluetooth: true,
      language: 'sv',
      live: null,
      sounds: true,
      rewrite: false,
      rewriteWhen: 'always',
      rewriteKey: 'ctrl',
      rewriteInstruction:
        'Skriv om texten till korrekt och tydlig text utan utfyllnadsord. Behåll innehållet.'
    })
  })

  it('saves how the key works and when to rewrite, and nothing it does not know', () => {
    const current = getSettings().dictation
    saveDictationSettings({
      ...current,
      hotkeyMode: 'toggle',
      rewriteWhen: 'without-key',
      rewriteKey: 'shift'
    })
    expect(getSettings().dictation).toMatchObject({
      hotkeyMode: 'toggle',
      rewriteWhen: 'without-key',
      rewriteKey: 'shift'
    })
    saveDictationSettings({
      ...current,
      hotkeyMode: 'dansa',
      rewriteWhen: 'ibland',
      rewriteKey: 'alt'
    } as never)
    expect(getSettings().dictation).toMatchObject({
      hotkeyMode: 'auto',
      rewriteWhen: 'always',
      rewriteKey: 'ctrl'
    })
  })

  it('takes dictation settings from Viska but never switches dictation on', () => {
    mergeImportedDictation({ hotkey: 'mouse4', enabled: true } as never)
    expect(getSettings().dictation).toMatchObject({ hotkey: 'mouse4', enabled: false })
    expect(getSettings().viskaImport).toBe(null)
    recordViskaImport({ at: '2026-10-20T08:00:00.000Z', terms: 3 })
    expect(getSettings().viskaImport).toEqual({ at: '2026-10-20T08:00:00.000Z', terms: 3 })
  })

  it('keeps referat in the background once dictation is on', () => {
    saveGeneralSettings({ runInBackground: false })
    saveDictationSettings({ ...getSettings().dictation, enabled: true, hotkey: ' F10 ' })
    expect(getSettings().dictation).toMatchObject({ enabled: true, hotkey: 'f10' })
    expect(getSettings().runInBackground).toBe(true)
  })
})
