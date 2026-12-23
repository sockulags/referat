import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  EFFORTS,
  type AgentModel,
  type ReasoningEffort,
  type AgentAction,
  type ConnectionTestResult
} from '../../shared/types'
import { AgentError, runOnce, TEXT_ONLY_INSTRUCTIONS } from './agent'
import {
  CODEX_LOGIN_MESSAGE,
  CodexError,
  codexErrorMessage,
  codexExecutable,
  codexSpawnArgs,
  connectCodex,
  openCodexSession,
  type CodexConnected
} from './codex'

const SCHEMA_TIMEOUT_MS = 30_000

/** The requests referat sends and the params fields it sets on them. */
export const CODEX_REQUESTS: Readonly<Record<string, readonly string[]>> = {
  initialize: ['clientInfo', 'capabilities'],
  'thread/start': [
    'cwd',
    'model',
    'approvalPolicy',
    'sandbox',
    'ephemeral',
    'developerInstructions',
    'config'
  ],
  'turn/start': ['threadId', 'input', 'approvalPolicy', 'sandboxPolicy', 'effort'],
  'account/read': ['refreshToken']
}

/** The notifications a turn's answer is read from. */
export const CODEX_NOTIFICATIONS: readonly string[] = [
  'item/agentMessage/delta',
  'item/completed',
  'turn/completed'
]

type Json = Record<string, unknown>
const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The params definition of a method in ClientRequest.json or ServerNotification.json. */
function methodParams(bundle: unknown, method: string): Json | null | undefined {
  if (!isRecord(bundle) || !Array.isArray(bundle.oneOf)) return undefined
  const variant = bundle.oneOf.find((entry) => {
    if (!isRecord(entry) || !isRecord(entry.properties)) return false
    const name = entry.properties.method
    return isRecord(name) && Array.isArray(name.enum) && name.enum.includes(method)
  })
  if (!isRecord(variant) || !isRecord(variant.properties)) return undefined
  const params = variant.properties.params
  if (!isRecord(params)) return null
  const ref = typeof params.$ref === 'string' ? params.$ref : null
  if (!ref) return params
  const name = ref.replace('#/definitions/', '')
  const definitions = isRecord(bundle.definitions) ? bundle.definitions : {}
  return isRecord(definitions[name]) ? definitions[name] : null
}

/**
 * What the installed codex lacks of what referat uses, from the schema files
 * it generated: "thread/start" for a missing method, "thread/start.ephemeral"
 * for a missing field. Empty when it has all of it.
 */
export function missingFromSchema(read: (file: string) => unknown): string[] {
  const missing: string[] = []
  const requests = read('ClientRequest.json')
  for (const [method, fields] of Object.entries(CODEX_REQUESTS)) {
    const params = methodParams(requests, method)
    if (params === undefined) {
      missing.push(method)
      continue
    }
    const properties = isRecord(params?.properties) ? params.properties : {}
    for (const field of fields) if (!(field in properties)) missing.push(`${method}.${field}`)
  }
  const notifications = read('ServerNotification.json')
  for (const method of CODEX_NOTIFICATIONS) {
    if (methodParams(notifications, method) === undefined) missing.push(method)
  }
  return missing
}

function runQuiet(
  executable: string,
  args: string[],
  timeoutMs: number
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const invocation = codexSpawnArgs(executable, args, process)
    let output = ''
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(invocation.command, invocation.args, {
        shell: false,
        windowsHide: true,
        windowsVerbatimArguments: invocation.verbatim,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (err) {
      resolve({ code: null, output: String(err) })
      return
    }
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')))
    child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')))
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ code: null, output: `${output}\n${String(err)}`.trim() })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, output: output.trim() })
    })
  })
}

/** Missing methods and fields, or null when this codex cannot describe its protocol. */
async function checkSchema(executable: string): Promise<string[] | null> {
  const dir = await mkdtemp(join(tmpdir(), 'referat-codex-schema-'))
  try {
    const run = await runQuiet(
      executable,
      ['app-server', 'generate-json-schema', '--out', dir],
      SCHEMA_TIMEOUT_MS
    )
    if (run.code !== 0) return null
    return missingFromSchema((file) => {
      const path = join(dir, file)
      if (!existsSync(path)) return undefined
      try {
        return JSON.parse(readFileSync(path, 'utf8')) as unknown
      } catch {
        return undefined
      }
    })
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

function accountLabel(account: unknown): string | undefined {
  if (!isRecord(account)) return undefined
  if (account.type === 'chatgpt') {
    return typeof account.email === 'string' ? account.email : 'ChatGPT'
  }
  if (account.type === 'apiKey') return 'API-nyckel'
  return 'Inloggad'
}

async function modelNames(connected: CodexConnected): Promise<AgentModel[]> {
  const models: AgentModel[] = []
  let cursor: string | undefined
  do {
    const page = await connected.connection.request('model/list', cursor ? { cursor } : {})
    for (const item of Array.isArray(page.data) ? page.data : []) {
      if (!isRecord(item) || item.hidden || typeof item.model !== 'string' || !item.model) continue
      const levels = Array.isArray(item.supportedReasoningEfforts)
        ? item.supportedReasoningEfforts
        : []
      models.push({
        id: item.model,
        label: typeof item.displayName === 'string' ? item.displayName : item.model,
        efforts: EFFORTS.filter((e) =>
          levels.some((level) => isRecord(level) && level.reasoningEffort === e)
        ),
        isDefault: item.isDefault === true
      })
    }
    cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined
  } while (cursor)
  return models
}

export async function listCodexModels(): Promise<AgentModel[]> {
  const connected = await connectCodex()
  try {
    return await modelNames(connected)
  } finally {
    connected.dispose()
  }
}

function actionFor(message: string): AgentAction | undefined {
  if (message === CODEX_LOGIN_MESSAGE) return { kind: 'codex-login' }
  return undefined
}

function failed(err: unknown, extra: Partial<ConnectionTestResult> = {}): ConnectionTestResult {
  const result: ConnectionTestResult =
    err instanceof CodexError
      ? { ok: false, message: codexErrorMessage(err), detail: err.detail }
      : err instanceof AgentError
        ? { ok: false, message: err.message, detail: err.detail }
        : { ok: false, message: 'Codex kunde inte testas', detail: String(err) }
  const action = actionFor(result.message)
  return { ...result, ...(action ? { action } : {}), ...extra }
}

/**
 * Find codex, check its protocol, read the account, and run one short turn
 * with the chosen model so a model the account cannot use shows up here
 * rather than at the first meeting.
 */
export async function testCodex(
  model: string,
  effort?: ReasoningEffort
): Promise<ConnectionTestResult> {
  let executable: string
  try {
    executable = codexExecutable()
  } catch (err) {
    return failed(err)
  }

  const missing = await checkSchema(executable)
  let connected: CodexConnected | undefined
  try {
    connected = await connectCodex()
    const version = connected.version ?? undefined
    if (missing === null || missing.length > 0) {
      return {
        ok: false,
        message: 'Codex kunde inte kontrolleras. Uppdatera referat.',
        detail:
          missing === null
            ? `Codex ${version ?? ''} kan inte beskriva sitt protokoll (generate-json-schema misslyckades).`
            : `Codex ${version ?? ''} saknar: ${missing.join(', ')}`,
        version
      }
    }
    const read = await connected.connection.request('account/read', { refreshToken: false })
    if (!read.account && read.requiresOpenaiAuth === true) {
      return {
        ok: false,
        message: CODEX_LOGIN_MESSAGE,
        version,
        action: { kind: 'codex-login' }
      }
    }
    const account = accountLabel(read.account)
    const models = await modelNames(connected).catch(() => [])
    connected.dispose()
    connected = undefined

    try {
      await runOnce(openCodexSession, 'Svara endast OK.', {
        model,
        effort,
        instructions: TEXT_ONLY_INSTRUCTIONS,
        timeoutMs: 60_000
      })
    } catch (err) {
      // Most often a model the account cannot use: the list lets the user
      // pick one that works.
      return failed(err, { version, account, models })
    }
    return {
      ok: true,
      message: 'Fungerar',
      version,
      account,
      models
    }
  } catch (err) {
    return failed(err)
  } finally {
    connected?.dispose()
  }
}
