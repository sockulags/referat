// Diarization client for the local companion server (multipart -> /diarize).
// The server decodes and concatenates all segment files onto one global
// timeline, so speaker labels are consistent across the whole meeting.

import { openAsBlob } from 'node:fs'
import { basename } from 'path'
import type { ConnectionTestResult } from '../../shared/types'
import type { DiarizationConfig } from '../settings'
import {
  ensureLocalAiComponentRunning,
  isLocalAiComponentInstalled,
  localAiComponentBaseUrl
} from '../localAiComponents'
import { isValidEmbedding } from '../diarize'
import {
  errorDetail,
  HttpError,
  isTimeoutError,
  providerFetch,
  readBodyText,
  TEST_TIMEOUT_MS,
  trimBaseUrl,
  WORK_TIMEOUT_MS
} from './shared'

/** One speaker turn on the global (concatenated) timeline, in seconds. */
export interface DiarizationTurn {
  startSec: number
  endSec: number
  speaker: string
}

interface RawTurn {
  start?: number
  end?: number
  speaker?: string
}

interface DiarizeResponse {
  turns?: RawTurn[]
  embeddings?: Record<string, unknown>
}

export interface DiarizationResult {
  turns: DiarizationTurn[]
  /** Speaker id -> voice embedding; only present when recognition is enabled. */
  embeddings?: Record<string, number[]>
}

/** Map the raw server payload to turns, tolerating missing/odd fields. */
function buildTurns(data: DiarizeResponse): DiarizationTurn[] {
  if (!Array.isArray(data.turns)) return []
  const turns: DiarizationTurn[] = []
  for (const t of data.turns) {
    const speaker = typeof t?.speaker === 'string' ? t.speaker.trim() : ''
    if (!speaker) continue // a turn without a speaker label is useless
    const startSec = typeof t.start === 'number' && Number.isFinite(t.start) ? t.start : 0
    const rawEnd = typeof t.end === 'number' && Number.isFinite(t.end) ? t.end : startSec
    turns.push({ startSec, endSec: Math.max(startSec, rawEnd), speaker })
  }
  return turns
}

/**
 * Only arrays of finite numbers count as embeddings; anything else the server
 * sends (wrong type, NaN, empty) is dropped entry by entry.
 */
function buildEmbeddings(data: DiarizeResponse): Record<string, number[]> | undefined {
  const raw = data.embeddings
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const embeddings: Record<string, number[]> = {}
  for (const [speaker, value] of Object.entries(raw)) {
    if (isValidEmbedding(value)) embeddings[speaker] = value
  }
  return Object.keys(embeddings).length > 0 ? embeddings : undefined
}

/**
 * The address to talk to, and — for the managed component — the guarantee that
 * something is listening on it.
 *
 * A managed component's address is not the base URL from settings. That field
 * describes an externally hosted server, is only editable when the "own server"
 * backend is selected, and installs upgraded from 0.2 still carry its original
 * default of `http://localhost:8300`. On Windows `localhost` resolves to `::1`
 * first, while the component binds `127.0.0.1` only, so the readiness probe
 * (which always used 127.0.0.1) passed while the actual request was refused —
 * surfacing as an undiagnosable "TypeError: fetch failed".
 */
async function resolveEndpoint(config: DiarizationConfig): Promise<string> {
  if (config.backend !== 'built-in') return trimBaseUrl(config.baseUrl)
  const component = isLocalAiComponentInstalled('diarization-gpu')
    ? 'diarization-gpu'
    : 'diarization-cpu'
  await ensureLocalAiComponentRunning(component)
  return localAiComponentBaseUrl(component)
}

/**
 * Diarize a meeting's audio segments. All files travel in ONE request, in
 * recording order — that is what keeps the speaker labels ('S1', 'S2', …)
 * globally consistent across files. With recognition enabled the server is
 * asked for one voice embedding per speaker as well.
 */
export async function diarize(
  audioFilePaths: string[],
  config: DiarizationConfig
): Promise<DiarizationResult> {
  const endpoint = await resolveEndpoint(config)
  const form = new FormData()
  for (const path of audioFilePaths) {
    // Keep one request for consistent speaker labels without first buffering
    // all segments of a long recording in the main process.
    form.append('files', await openAsBlob(path, { type: 'audio/webm' }), basename(path))
  }
  if (config.recognitionEnabled) form.append('embeddings', 'true')

  const url = `${endpoint}/diarize`
  const res = await providerFetch(url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(WORK_TIMEOUT_MS)
  })

  if (!res.ok) {
    throw new HttpError(res.status, await readBodyText(res))
  }

  const data = (await res.json()) as DiarizeResponse
  const turns = buildTurns(data)
  if (!config.recognitionEnabled) return { turns }
  const embeddings = buildEmbeddings(data)
  return embeddings ? { turns, embeddings } : { turns }
}

interface HealthResponse {
  status?: string
  model?: string
  device?: string
}

export async function testDiarizationConnection(
  config: DiarizationConfig
): Promise<ConnectionTestResult> {
  let base: string
  try {
    base = await resolveEndpoint(config)
  } catch (err) {
    return {
      ok: false,
      message: 'Den lokala talaridentifieringen är inte redo',
      detail: errorDetail(err)
    }
  }
  try {
    const res = await providerFetch(`${base}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS)
    })

    if (res.ok) {
      let detail = `HTTP ${res.status} ${res.statusText}`
      try {
        const data = (await res.json()) as HealthResponse
        const parts: string[] = []
        if (typeof data.model === 'string' && data.model) parts.push(`modell: ${data.model}`)
        if (typeof data.device === 'string' && data.device) parts.push(`enhet: ${data.device}`)
        if (parts.length > 0) detail = `${detail} — ${parts.join(', ')}`
      } catch {
        // Non-JSON health body: keep the plain HTTP detail.
      }
      return { ok: true, message: 'Anslutningen fungerar', detail }
    }

    return {
      ok: false,
      message: `Servern svarade med ett fel (${res.status})`,
      detail: `HTTP ${res.status} ${res.statusText}`
    }
  } catch (err) {
    if (isTimeoutError(err)) {
      return { ok: false, message: 'Servern svarar inte (timeout)', detail: errorDetail(err) }
    }
    return {
      ok: false,
      message: 'Servern svarar inte — kontrollera adressen',
      detail: errorDetail(err)
    }
  }
}
