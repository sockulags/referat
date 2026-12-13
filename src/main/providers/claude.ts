// Claude through the Claude Agent SDK, with the Claude Code program referat
// downloads itself (claudeRuntime.ts). A session is one SDK query fed one user
// message per turn. It has no tool, no MCP server, no settings of the user or
// a project (so no hook, plugin, skill or CLAUDE.md), no stored session, and
// runs in an empty folder: the model can only answer with words.

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  AccountInfo,
  ModelInfo,
  Options,
  SDKMessage,
  SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import {
  EFFORTS,
  type AgentModel,
  type ReasoningEffort,
  type ConnectionTestResult
} from '../../shared/types'
import {
  claudeExecutablePath,
  isClaudeRuntimeInstalled,
  installClaudeRuntime
} from '../claudeRuntime'
import {
  AgentError,
  AsyncQueue,
  runOnce,
  TEXT_ONLY_INSTRUCTIONS,
  type AgentSession,
  type AgentSessionOptions,
  type AgentTurnOptions
} from './agent'
import { removeWorkDir } from './codex'

const STDERR_LINES = 20

/** The part of the SDK's Query this module uses, so tests can hand in a fake. */
export interface ClaudeQuery extends AsyncIterable<SDKMessage> {
  accountInfo(): Promise<AccountInfo>
  supportedModels(): Promise<ModelInfo[]>
  close(): void
}

export type QueryFunction = (params: {
  prompt: AsyncIterable<SDKUserMessage>
  options: Options
}) => ClaudeQuery

// The SDK is ESM only; the main process is CommonJS, so it loads on first use.
let loaded: QueryFunction | null = null
async function loadQuery(): Promise<QueryFunction> {
  if (!loaded) {
    const sdk = await import('@anthropic-ai/claude-agent-sdk')
    loaded = sdk.query as unknown as QueryFunction
  }
  return loaded
}

function userMessage(text: string): SDKUserMessage {
  return {
    type: 'user',
    message: { role: 'user', content: text },
    parent_tool_use_id: null
  }
}

/** Options for a session that can only read its prompt and write text. */
export function textOnlyOptions(
  options: AgentSessionOptions,
  cwd: string,
  stderr: (line: string) => void
): Options {
  const model = options.model.trim()
  return {
    cwd,
    pathToClaudeCodeExecutable: claudeExecutablePath(),
    env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'referat' },
    ...(model ? { model } : {}),
    ...(options.effort ? { effort: options.effort } : {}),
    systemPrompt: options.instructions,
    tools: [],
    allowedTools: [],
    mcpServers: {},
    strictMcpConfig: true,
    settingSources: [],
    extraArgs: {},
    permissionMode: 'dontAsk',
    canUseTool: () => Promise.resolve({ behavior: 'deny', message: 'Inga verktyg.' } as const),
    persistSession: false,
    includePartialMessages: true,
    stderr: (data) => stderr(data.trimEnd())
  }
}

/** A failed turn's text, from the result message. */
function resultFailure(message: Extract<SDKMessage, { type: 'result' }>): string | null {
  if (message.subtype === 'success') return message.is_error ? message.result || 'error' : null
  return message.errors.join('\n') || message.subtype
}

/** Whether Claude Code says it has no login to use. */
export function isLoginFailure(text: string): boolean {
  const lower = text.toLowerCase()
  return (
    lower.includes('not logged in') ||
    lower.includes('/login') ||
    lower.includes('invalid api key') ||
    lower.includes('authentication') ||
    lower.includes('oauth')
  )
}

export function claudeErrorMessage(detail: string): string {
  if (isLoginFailure(detail)) return 'Logga in i Claude Code'
  const lower = detail.toLowerCase()
  if (lower.includes('model') && (lower.includes('not found') || lower.includes('invalid'))) {
    return 'Claude kan inte använda modellen — ange en annan modell under Inställningar → AI-tjänst'
  }
  if (lower.includes('rate limit') || lower.includes('usage limit')) {
    return 'Claude har nått sin användningsgräns — försök igen senare'
  }
  return 'Claude kunde inte skapa texten'
}

class ClaudeSession implements AgentSession {
  private readonly input = new AsyncQueue<SDKUserMessage>()
  private readonly abort = new AbortController()
  private readonly stderr: string[] = []
  private query: ClaudeQuery | null = null
  private iterator: AsyncIterator<SDKMessage> | null = null
  private closed = false
  /** Read by the test: the version and account Claude Code reported. */
  version: string | null = null
  accountRequest: Promise<AccountInfo | undefined> = Promise.resolve(undefined)

  constructor(
    private readonly create: QueryFunction,
    private readonly options: AgentSessionOptions,
    private readonly workDir: string
  ) {}

  private start(): AsyncIterator<SDKMessage> {
    if (this.iterator) return this.iterator
    const options = textOnlyOptions(this.options, this.workDir, (line) => {
      this.stderr.push(line)
      if (this.stderr.length > STDERR_LINES) this.stderr.shift()
    })
    options.abortController = this.abort
    this.query = this.create({ prompt: this.input, options })
    this.iterator = this.query[Symbol.asyncIterator]()
    return this.iterator
  }

  async send(prompt: string, options: AgentTurnOptions): Promise<string> {
    if (this.closed) throw new AgentError('Claude-sessionen är stängd')
    const iterator = this.start()
    this.input.push(userMessage(prompt))
    const timer = setTimeout(() => this.abort.abort(), options.timeoutMs)
    let streamed = ''
    try {
      for (;;) {
        const next = await iterator.next()
        if (next.done) {
          const detail = this.abort.signal.aborted
            ? 'Tidsgränsen för svaret passerades'
            : (this.stderr.at(-1) ?? 'Claude Code avslutades innan det svarade')
          throw new AgentError(
            this.abort.signal.aborted ? 'Claude svarar inte (timeout)' : claudeErrorMessage(detail),
            detail
          )
        }
        const message = next.value
        if (message.type === 'system' && message.subtype === 'init') {
          this.version = message.claude_code_version
          const query = this.query
          this.accountRequest = query
            ? query.accountInfo().catch(() => undefined)
            : this.accountRequest
        } else if (message.type === 'stream_event' && message.parent_tool_use_id === null) {
          const event = message.event
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            streamed += event.delta.text
            options.onDelta?.(event.delta.text)
          }
        } else if (message.type === 'result') {
          const failure = resultFailure(message)
          if (failure !== null) throw new AgentError(claudeErrorMessage(failure), failure)
          return message.subtype === 'success' && message.result ? message.result : streamed
        }
      }
    } catch (err) {
      if (err instanceof AgentError) throw err
      const detail = this.stderr.at(-1) ? `${String(err)}\n${this.stderr.at(-1)}` : String(err)
      throw new AgentError(
        this.abort.signal.aborted ? 'Claude svarar inte (timeout)' : claudeErrorMessage(detail),
        detail
      )
    } finally {
      clearTimeout(timer)
    }
  }

  models(): Promise<ModelInfo[]> {
    this.start()
    return this.query ? this.query.supportedModels().catch(() => []) : Promise.resolve([])
  }

  close(): void {
    this.closed = true
    this.input.end()
    this.query?.close()
    removeWorkDir(this.workDir)
  }
}

async function openSession(
  options: AgentSessionOptions,
  create?: QueryFunction
): Promise<ClaudeSession> {
  if (!isClaudeRuntimeInstalled()) {
    await installClaudeRuntime()
  }
  const query = create ?? (await loadQuery())
  const workDir = await mkdtemp(join(tmpdir(), 'referat-claude-'))
  return new ClaudeSession(query, options, workDir)
}

export function openClaudeSession(
  options: AgentSessionOptions,
  create?: QueryFunction
): Promise<AgentSession> {
  return openSession(options, create)
}

function choices(models: ModelInfo[]): AgentModel[] {
  return models.map((info) => ({
    id: info.value,
    label: info.displayName || info.value,
    isDefault: info.value === 'default',
    efforts:
      info.supportsEffort === false
        ? []
        : EFFORTS.filter(
            (e) =>
              info.supportedEffortLevels?.includes(e) ??
              (info.supportsEffort && ['low', 'medium', 'high'].includes(e))
          )
  }))
}

let preparedForRecording = false

/** Start the installed runtime once while recording. No prompt, audio or meeting
 * data enters this session. A cold start can add several seconds after Stop. */
export async function prepareClaudeForRecording(create?: QueryFunction): Promise<void> {
  if (preparedForRecording || !isClaudeRuntimeInstalled()) return
  preparedForRecording = true
  try {
    const session = await openSession({ model: '', instructions: TEXT_ONLY_INSTRUCTIONS }, create)
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        session.models(),
        new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, 15000)
        })
      ])
    } finally {
      clearTimeout(timeout)
      session.close()
    }
  } catch {
    // Recording must not depend on a working SDK. Correction reports real errors.
  }
}

export async function listClaudeModels(): Promise<AgentModel[]> {
  if (!isClaudeRuntimeInstalled()) return []
  const session = await openSession({ model: '', instructions: TEXT_ONLY_INSTRUCTIONS })
  try {
    return choices(await session.models())
  } finally {
    session.close()
  }
}
function accountLabel(account: AccountInfo | undefined): string | undefined {
  if (!account) return undefined
  return account.email ?? account.organization ?? account.subscriptionType ?? 'Inloggad'
}

/** One short turn: proves the program starts, the login works and the model answers. */
export async function testClaude(
  model: string,
  create?: QueryFunction,
  effort?: ReasoningEffort
): Promise<ConnectionTestResult> {
  if (!isClaudeRuntimeInstalled()) {
    return {
      ok: false,
      message: 'Claude-programmet behöver laddas ner (cirka 335 MB på disk)',
      action: { kind: 'download-claude' }
    }
  }
  let session: ClaudeSession | undefined
  try {
    session = await openSession({ model, effort, instructions: TEXT_ONLY_INSTRUCTIONS }, create)
    await session.send('Svara endast OK.', { timeoutMs: 120_000 })
    const account = accountLabel(await session.accountRequest)
    const models = choices(await session.models())
    return {
      ok: true,
      message: 'Fungerar',
      version: session.version ?? undefined,
      account,
      models
    }
  } catch (err) {
    const detail = err instanceof AgentError ? err.detail : String(err)
    const message = err instanceof AgentError ? err.message : claudeErrorMessage(detail)
    return {
      ok: false,
      message,
      detail,
      version: session?.version ?? undefined,
      ...(isLoginFailure(detail) ? { action: { kind: 'claude-login' as const } } : {})
    }
  } finally {
    session?.close()
  }
}

/** A single turn in a new session, for summaries and other one-off jobs. */
export function runClaudeOnce(
  prompt: string,
  options: AgentSessionOptions & AgentTurnOptions
): Promise<string> {
  return runOnce(openClaudeSession, prompt, options)
}

/**
 * Whether Claude Code has been logged in on this computer: its stored login,
 * or a token in the environment. Every Claude Code, the SDK's included, reads
 * the same place.
 */
export function hasClaudeLogin(): boolean {
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.ANTHROPIC_API_KEY) return true
  const configDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
  return existsSync(join(configDir, '.credentials.json'))
}

/**
 * Run `claude auth login` in a console window of its own; it opens the
 * browser to sign in. The login is stored where every Claude Code reads it.
 */
export function openClaudeLogin(): void {
  if (!isClaudeRuntimeInstalled()) throw new Error('Claude-programmet är inte nedladdat')
  // Through `start`, so the program gets the new console's own input and
  // output; a detached child with ignored stdio could not be typed into.
  const child = spawn(
    process.env.COMSPEC ?? 'cmd.exe',
    ['/d', '/c', 'start', '"Claude Code"', `"${claudeExecutablePath()}"`, 'auth', 'login'],
    { cwd: homedir(), detached: true, stdio: 'ignore', windowsVerbatimArguments: true }
  )
  child.unref()
}
