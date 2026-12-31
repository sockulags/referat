// Settings persistence. Stored as JSON in userData/settings.json.
// API keys are encrypted with Electron safeStorage and kept as base64 ciphertext;
// the plaintext key never crosses back to the renderer.

import { app, safeStorage } from 'electron'
import { EFFORTS, type AgentPreferences, type ReasoningEffort } from '../shared/types'
import { join } from 'path'
import { readFileSync, existsSync } from 'fs'
import { summaryRoute } from './agenda'
import type {
  AppSettings,
  DictationSettings,
  SaveTranscriptionSettings,
  SaveSummarySettings,
  SaveGeneralSettings,
  SpeechModel,
  DictationBackend,
  SummaryTemplate
} from '../shared/types'
import {
  builtInTemplates,
  DEFAULT_PROMPT_TEMPLATE,
  DEFAULT_TEMPLATE_ID,
  PROTOCOL_TEMPLATE_ID,
  SUPERSEDED_PROMPTS
} from './summaryTemplates'
import { isLiveTranscriptionOn } from '../shared/live'
import { writeJsonAtomic } from './jsonFile'

/** On-disk shape: like AppSettings but with encrypted key blobs instead of hasApiKey. */
interface StoredTranscription {
  preset: AppSettings['transcription']['preset']
  baseUrl: string
  model: string
  language: string
  /** base64 safeStorage ciphertext, or empty/undefined when no key stored. */
  apiKeyEnc?: string
  /** Absent until the user chooses; see src/shared/live.ts for the default. */
  live?: boolean
}

interface StoredSummary extends AgentPreferences {
  preset: AppSettings['summary']['preset']
  backend: AppSettings['summary']['backend']
  apiFlavor: AppSettings['summary']['apiFlavor']
  baseUrl: string
  model: string
  templates: SummaryTemplate[]
  defaultTemplateId: string
  apiKeyEnc?: string
}

interface StoredSettings {
  transcription: StoredTranscription
  summary: StoredSummary
  dictation: DictationSettings
  viskaImport?: { at: string; terms: number }
  /** Bluetooth headsets the user has been told dictation leaves alone. */
  headsetNotices?: string[]
  dictationBackend: DictationBackend
  speechModel: SpeechModel
  microphoneId: string
  captureSystemAudio: boolean
  runInBackground: boolean
  openAtLogin: boolean
  detectCalls: boolean
  consentMessage: string
  userName: string
  theme: AppSettings['theme']
  onboardingCompleted: boolean
}

/** Reject anything on disk that is not a usable template. */
function isTemplate(value: unknown): value is SummaryTemplate {
  const t = value as Partial<SummaryTemplate> | null
  return (
    !!t &&
    typeof t.id === 'string' &&
    t.id.length > 0 &&
    typeof t.name === 'string' &&
    typeof t.promptTemplate === 'string'
  )
}

/**
 * Resolve the template list from what is on disk. Built-in templates always
 * come back, in their canonical order, so a template added in a later version
 * appears after an upgrade; the user's edits to a built-in survive because the
 * stored name and prompt win. Custom templates follow, in their stored order.
 *
 * `legacyPrompt` is the single 0.5 prompt. A hand-edited one becomes the
 * protocol template's text — the alternative would silently discard it.
 */
function normalizeTemplates(stored: unknown, legacyPrompt?: string): SummaryTemplate[] {
  const builtIns = builtInTemplates()
  const list = Array.isArray(stored) ? stored.filter(isTemplate) : []
  if (list.length === 0) {
    if (legacyPrompt && legacyPrompt !== DEFAULT_PROMPT_TEMPLATE) {
      return builtIns.map((t) =>
        t.id === PROTOCOL_TEMPLATE_ID ? { ...t, promptTemplate: legacyPrompt } : t
      )
    }
    return builtIns
  }
  const byId = new Map(list.map((t) => [t.id, t]))
  const merged = builtIns.map((t) => {
    const s = byId.get(t.id)
    if (!s) return t
    // An earlier built-in text, unchanged, is not the user's: give it the current one.
    const untouched = SUPERSEDED_PROMPTS[t.id]?.includes(s.promptTemplate)
    return { ...t, name: s.name, promptTemplate: untouched ? t.promptTemplate : s.promptTemplate }
  })
  const builtInIds = new Set(builtIns.map((t) => t.id))
  const custom = list
    .filter((t) => !builtInIds.has(t.id))
    .map((t) => ({ id: t.id, name: t.name, promptTemplate: t.promptTemplate, builtIn: false }))
  return [...merged, ...custom]
}

/**
 * Before 0.15 Codex ran as `codex exec` under the backend 'codex-cli'. It is
 * the same choice now, through the app-server, with the same model.
 */
function migratedBackend(stored: unknown): Partial<StoredSummary> {
  return stored === 'codex-cli' ? { backend: 'codex' } : {}
}

/** Fall back to the default template when the stored id no longer exists. */
function resolveDefaultId(templates: SummaryTemplate[], stored: unknown): string {
  if (typeof stored === 'string' && templates.some((t) => t.id === stored)) return stored
  return templates.some((t) => t.id === DEFAULT_TEMPLATE_ID) ? DEFAULT_TEMPLATE_ID : templates[0].id
}

function defaults(): StoredSettings {
  return {
    transcription: {
      preset: 'built-in',
      baseUrl: 'http://127.0.0.1:8310/v1',
      model: 'KBLab/kb-whisper-small',
      language: 'sv'
    },
    summary: {
      preset: 'local',
      backend: 'http',
      apiFlavor: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      model: '',
      templates: builtInTemplates(),
      defaultTemplateId: DEFAULT_TEMPLATE_ID
    },
    dictation: {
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
    },
    dictationBackend: 'faster-whisper',
    speechModel: 'auto',
    microphoneId: '',
    captureSystemAudio: true,
    runInBackground: false,
    openAtLogin: false,
    detectCalls: true,
    consentMessage:
      'Det här mötet spelas in med referat för att skriva protokoll. Ljudet stannar på min dator. Säg till om du inte vill bli inspelad.',
    userName: '',
    theme: 'system',
    onboardingCompleted: false
  }
}

let cache: StoredSettings | null = null

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function load(): StoredSettings {
  if (cache) return cache
  const base = defaults()
  try {
    const path = settingsPath()
    if (existsSync(path)) {
      const parsed = JSON.parse(readFileSync(path, 'utf-8')) as Partial<StoredSettings>
      // 0.5 and earlier stored a single promptTemplate here instead of a list.
      const storedSummary = parsed.summary as
        (StoredSummary & { promptTemplate?: string }) | undefined
      const templates = normalizeTemplates(storedSummary?.templates, storedSummary?.promptTemplate)
      cache = {
        transcription: { ...base.transcription, ...parsed.transcription },
        summary: {
          ...base.summary,
          ...parsed.summary,
          ...migratedBackend(parsed.summary?.backend),
          templates,
          // A 0.5 user had only the protocol, so that is the template they chose.
          defaultTemplateId: resolveDefaultId(
            templates,
            storedSummary?.defaultTemplateId ??
              (storedSummary?.promptTemplate !== undefined ? PROTOCOL_TEMPLATE_ID : undefined)
          )
        },
        dictation: { ...base.dictation, ...parsed.dictation },
        ...(parsed.viskaImport ? { viskaImport: parsed.viskaImport } : {}),
        ...(Array.isArray(parsed.headsetNotices)
          ? { headsetNotices: parsed.headsetNotices.filter((n) => typeof n === 'string') }
          : {}),
        dictationBackend:
          parsed.dictationBackend === 'whisper.cpp' ? 'whisper.cpp' : base.dictationBackend,
        speechModel: SPEECH_MODELS.includes(parsed.speechModel as SpeechModel)
          ? (parsed.speechModel as SpeechModel)
          : base.speechModel,
        microphoneId: parsed.microphoneId ?? base.microphoneId,
        captureSystemAudio: parsed.captureSystemAudio ?? base.captureSystemAudio,
        runInBackground: parsed.runInBackground ?? base.runInBackground,
        openAtLogin: parsed.openAtLogin ?? base.openAtLogin,
        detectCalls: parsed.detectCalls ?? base.detectCalls,
        consentMessage: parsed.consentMessage ?? base.consentMessage,
        userName: parsed.userName ?? base.userName,
        theme: parsed.theme ?? base.theme,
        onboardingCompleted: parsed.onboardingCompleted ?? base.onboardingCompleted
      }
      return cache
    }
  } catch (err) {
    console.error('Failed to read settings.json, using defaults', err)
  }
  cache = base
  return cache
}

function persist(s: StoredSettings): void {
  cache = s
  try {
    writeJsonAtomic(settingsPath(), s)
  } catch (err) {
    console.error('Failed to write settings.json', err)
  }
}

/** Encrypt a plaintext key to base64 ciphertext. The product promise is that
 * keys never touch disk in plaintext, so if OS encryption is unavailable
 * (rare on Windows) we refuse to store the key rather than fall back. */
function encryptKey(plain: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(
      'Nyckeln kan inte sparas: Windows-kryptering (DPAPI) är inte tillgänglig på den här datorn.'
    )
  }
  return safeStorage.encryptString(plain).toString('base64')
}

function decryptKey(enc: string | undefined): string {
  if (!enc) return ''
  try {
    if (!safeStorage.isEncryptionAvailable()) return ''
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch (err) {
    console.error('Failed to decrypt API key', err)
    return ''
  }
}

/**
 * Resolve the incoming apiKey field against the currently stored ciphertext.
 * - field absent      -> keep existing
 * - field === ''      -> clear
 * - field non-empty   -> encrypt & replace
 */
function resolveKey(
  incoming: string | undefined,
  existingEnc: string | undefined
): string | undefined {
  if (incoming === undefined) return existingEnc
  if (incoming === '') return undefined
  return encryptKey(incoming)
}

export function getSettings(): AppSettings {
  const s = load()
  return {
    transcription: {
      preset: s.transcription.preset,
      baseUrl: s.transcription.baseUrl,
      model: s.transcription.model,
      language: s.transcription.language,
      hasApiKey: !!s.transcription.apiKeyEnc,
      live: typeof s.transcription.live === 'boolean' ? s.transcription.live : null
    },
    summary: {
      preset: s.summary.preset,
      backend: s.summary.backend,
      apiFlavor: s.summary.apiFlavor,
      baseUrl: s.summary.baseUrl,
      model: s.summary.model,
      ...agentPreferences(s.summary),
      hasApiKey: !!s.summary.apiKeyEnc,
      agendaRoute: summaryRoute(s.summary),
      templates: s.summary.templates,
      defaultTemplateId: s.summary.defaultTemplateId
    },
    dictation: { ...s.dictation },
    viskaImport: s.viskaImport ?? null,
    dictationBackend: s.dictationBackend,
    speechModel: s.speechModel,
    microphoneId: s.microphoneId,
    captureSystemAudio: s.captureSystemAudio,
    runInBackground: s.runInBackground,
    openAtLogin: s.openAtLogin,
    detectCalls: s.detectCalls,
    consentMessage: s.consentMessage,
    userName: s.userName,
    theme: s.theme,
    onboardingCompleted: s.onboardingCompleted
  }
}

export function saveTranscriptionSettings(payload: SaveTranscriptionSettings): void {
  const s = load()
  s.transcription = {
    preset: payload.preset,
    baseUrl: payload.baseUrl,
    model: payload.model,
    language: payload.language,
    apiKeyEnc: resolveKey(payload.apiKey, s.transcription.apiKeyEnc),
    live: payload.live === undefined ? s.transcription.live : (payload.live ?? undefined)
  }
  persist(s)
}

function agentPreferences(s: AgentPreferences & Pick<StoredSummary, 'backend'>): AgentPreferences {
  if (s.backend !== 'codex' && s.backend !== 'claude') return {}
  return {
    effort: s.effort && EFFORTS.includes(s.effort) ? s.effort : undefined,
    correctionModel:
      typeof s.correctionModel === 'string' ? s.correctionModel.trim() || undefined : undefined,
    correctionEffort:
      s.correctionEffort && EFFORTS.includes(s.correctionEffort) ? s.correctionEffort : undefined
  }
}

export function saveSummarySettings(payload: SaveSummarySettings): void {
  const s = load()
  // The renderer may send a list that dropped a built-in or renamed one;
  // normalize so the built-ins always survive a save.
  const templates = normalizeTemplates(payload.templates)
  s.summary = {
    preset: payload.preset,
    backend: payload.backend,
    apiFlavor: payload.apiFlavor,
    baseUrl: payload.baseUrl,
    model: payload.model,
    ...agentPreferences(payload),
    templates,
    defaultTemplateId: resolveDefaultId(templates, payload.defaultTemplateId),
    apiKeyEnc: resolveKey(payload.apiKey, s.summary.apiKeyEnc)
  }
  persist(s)
}

/**
 * The template with this id, falling back to the meeting-independent default
 * when the id is unknown (a template the user has since deleted).
 */
export function getSummaryTemplate(id: string | undefined): SummaryTemplate {
  const s = load().summary
  return s.templates.find((t) => t.id === id) ?? getDefaultSummaryTemplate()
}

function getDefaultSummaryTemplate(): SummaryTemplate {
  const s = load().summary
  return s.templates.find((t) => t.id === s.defaultTemplateId) ?? s.templates[0]
}

/**
 * Remember the template last used to start a recording, so the picker opens on
 * it next time. Unknown ids are ignored rather than stored.
 */
export function setDefaultSummaryTemplate(id: string): void {
  const s = load()
  if (!s.summary.templates.some((t) => t.id === id)) return
  if (s.summary.defaultTemplateId === id) return
  s.summary = { ...s.summary, defaultTemplateId: id }
  persist(s)
}

export function saveDictationSettings(payload: DictationSettings): void {
  const s = load()
  s.dictation = {
    enabled: payload.enabled,
    hotkey: payload.hotkey.trim().toLowerCase() || 'f9',
    hotkeyMode: (['auto', 'hold', 'toggle'] as const).includes(payload.hotkeyMode)
      ? payload.hotkeyMode
      : 'auto',
    microphone: payload.microphone,
    avoidBluetooth: payload.avoidBluetooth,
    language: payload.language === 'en' ? 'en' : 'sv',
    live: payload.live,
    sounds: payload.sounds,
    rewrite: payload.rewrite,
    rewriteWhen: (['always', 'with-key', 'without-key'] as const).includes(payload.rewriteWhen)
      ? payload.rewriteWhen
      : 'always',
    rewriteKey: payload.rewriteKey === 'shift' ? 'shift' : 'ctrl',
    rewriteInstruction: payload.rewriteInstruction.trim() || defaults().dictation.rewriteInstruction
  }
  // Dictation only works while referat runs, so it keeps referat in the tray.
  if (payload.enabled) s.runInBackground = true
  persist(s)
}

/**
 * Take dictation settings brought over from Viska. Whether dictation is on
 * is never among them: that stays the user's choice in referat.
 */
export function mergeImportedDictation(patch: Partial<DictationSettings>): void {
  const s = load()
  const rest = { ...patch }
  delete rest.enabled
  s.dictation = { ...s.dictation, ...rest }
  persist(s)
}

export function headsetNoticesShown(): string[] {
  return load().headsetNotices ?? []
}

export function markHeadsetNoticeShown(headset: string): void {
  const s = load()
  const shown = s.headsetNotices ?? []
  if (shown.includes(headset)) return
  s.headsetNotices = [...shown, headset]
  persist(s)
}

export function recordViskaImport(record: { at: string; terms: number }): void {
  const s = load()
  s.viskaImport = record
  persist(s)
}

const SPEECH_MODELS: SpeechModel[] = ['auto', 'small', 'medium', 'large']

export function saveGeneralSettings(payload: SaveGeneralSettings): void {
  const s = load()
  if (payload.dictationBackend === 'whisper.cpp' || payload.dictationBackend === 'faster-whisper') {
    s.dictationBackend = payload.dictationBackend
  }
  if (payload.speechModel !== undefined && SPEECH_MODELS.includes(payload.speechModel)) {
    s.speechModel = payload.speechModel
  }
  if (payload.microphoneId !== undefined) s.microphoneId = payload.microphoneId
  if (payload.captureSystemAudio !== undefined) s.captureSystemAudio = payload.captureSystemAudio
  if (payload.runInBackground !== undefined) s.runInBackground = payload.runInBackground
  if (payload.openAtLogin !== undefined) s.openAtLogin = payload.openAtLogin
  if (payload.detectCalls !== undefined) s.detectCalls = payload.detectCalls
  if (payload.consentMessage !== undefined) s.consentMessage = payload.consentMessage.trim()
  if (payload.userName !== undefined) s.userName = payload.userName.trim()
  if (payload.theme !== undefined) s.theme = payload.theme
  if (payload.onboardingCompleted !== undefined) s.onboardingCompleted = payload.onboardingCompleted
  persist(s)
}

// ---- Internal config accessors (main-only; include decrypted key) ----

export interface TranscriptionConfig {
  preset: AppSettings['transcription']['preset']
  baseUrl: string
  model: string
  language: string
  apiKey: string
  /** Resolved: the user's choice, or the default for this transcriber. */
  live: boolean
}

/** How to reach the model. Which prompt to send is decided per summary. */
export interface SummaryConfig {
  backend: AppSettings['summary']['backend']
  apiFlavor: AppSettings['summary']['apiFlavor']
  baseUrl: string
  model: string
  effort?: ReasoningEffort
  apiKey: string
}

export function getTranscriptionConfig(): TranscriptionConfig {
  const s = load()
  return {
    preset: s.transcription.preset,
    baseUrl: s.transcription.baseUrl,
    model: s.transcription.model,
    language: s.transcription.language,
    apiKey: decryptKey(s.transcription.apiKeyEnc),
    live: isLiveTranscriptionOn(
      s.transcription.live,
      s.transcription.preset,
      s.transcription.baseUrl
    )
  }
}

/** What to call the person at the microphone. Empty when never set. */
export function getUserName(): string {
  return load().userName
}

export function getSummaryConfig(task: 'summary' | 'correction' = 'summary'): SummaryConfig {
  const s = load()
  const prefs = agentPreferences(s.summary)
  const correction = task === 'correction'
  return {
    backend: s.summary.backend,
    apiFlavor: s.summary.apiFlavor,
    baseUrl: s.summary.baseUrl,
    model: (correction && prefs.correctionModel) || s.summary.model,
    effort: correction
      ? (prefs.correctionEffort ?? (prefs.correctionModel ? undefined : prefs.effort))
      : prefs.effort,
    apiKey: decryptKey(s.summary.apiKeyEnc)
  }
}
