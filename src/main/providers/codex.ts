// Codex through `codex app-server`: newline-delimited JSON-RPC over the
// app-server's stdio. It uses the user's existing local Codex login and never
// takes or stores an API key. Each session is its own app-server process with
// one ephemeral thread in an empty folder, with every tool Codex offers turned
// off, so a session can only read the prompt and answer with text.

import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, win32 as winPath, posix } from 'node:path'
import { createInterface } from 'node:readline'
import { AgentError, type AgentSession, type AgentSessionOptions } from './agent'

const CODEX_COMMAND = 'codex'
const STDERR_LINES = 20
/** How long one JSON-RPC request may take; a turn has its own timeout. */
const REQUEST_TIMEOUT_MS = 60_000

export type CodexErrorKind = 'not-found' | 'access-denied' | 'timeout' | 'exited' | 'rpc' | 'failed'

export class CodexError extends Error {
  constructor(
    public kind: CodexErrorKind,
    message: string,
    public detail = message
  ) {
    super(message)
    this.name = 'CodexError'
  }
}

export interface CodexLookup {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  home: string
  resources?: string
  isFile: (path: string) => boolean
}

function realLookup(): CodexLookup {
  return {
    platform: process.platform,
    env: process.env,
    home: homedir(),
    resources: process.versions.electron && !process.defaultApp ? process.resourcesPath : undefined,
    isFile: (path) => {
      try {
        return statSync(path).isFile()
      } catch {
        return false
      }
    }
  }
}
export function codexInstallCandidates({ home }: CodexLookup): string[] {
  const { join } = posix
  return [
    '/opt/homebrew/bin/codex',
    '/usr/local/bin/codex',
    join(home, '.codex', 'bin', 'codex'),
    join(home, '.local', 'bin', 'codex'),
    join(home, '.bun', 'bin', 'codex')
  ]
}

function pathCandidates({ env }: CodexLookup): string[] {
  return (env.PATH ?? '')
    .split(':')
    .filter(Boolean)
    .map((dir) => posix.join(dir, CODEX_COMMAND))
}

export function resolveCodexExecutable(
  lookup: CodexLookup = realLookup()
): { executable: string } | { searched: string[] } {
  const override = !lookup.resources && lookup.env.REFERAT_CODEX_PATH?.trim()
  if (override) {
    return lookup.isFile(override) ? { executable: override } : { searched: [override] }
  }
  if (lookup.platform === 'win32') {
    const root = lookup.resources
      ? winPath.join(lookup.resources, 'codex')
      : winPath.join(
          process.cwd(),
          'node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc'
        )
    const executable = winPath.join(root, 'bin', 'codex.exe')
    return lookup.isFile(executable) ? { executable } : { searched: [executable] }
  }
  const searched = [...pathCandidates(lookup), ...codexInstallCandidates(lookup)]
  const found = searched.find(lookup.isFile)
  if (found) return { executable: found }
  return { searched: [...new Set(codexInstallCandidates(lookup))] }
}

export function codexExecutable(): string {
  const resolved = resolveCodexExecutable()
  if ('searched' in resolved) {
    throw new CodexError(
      'not-found',
      'Codex hittades inte',
      `Sökte i:\n${resolved.searched.join('\n')}`
    )
  }
  return resolved.executable
}

export function hasCodexLogin(): boolean {
  return Boolean(
    (process.defaultApp && process.env.REFERAT_CODEX_PATH) ||
    existsSync(join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'auth.json'))
  )
}

export async function openCodexLogin(): Promise<void> {
  const child = spawn(codexExecutable(), ['login'], {
    cwd: homedir(),
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  })
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('spawn', resolve)
  })
  child.unref()
}

function quoteForCmd(value: string): string {
  return `"${value.replaceAll('"', '\\"')}"`
}

/**
 * Node refuses to spawn `.cmd`/`.bat` files directly, so an npm-installed Codex
 * has to go through cmd.exe. The arguments are fixed constants or paths referat
 * chose — no transcript text reaches them; prompts travel over stdin.
 */
export function codexSpawnArgs(
  executable: string,
  args: readonly string[],
  lookup: Pick<CodexLookup, 'platform' | 'env'>
): { command: string; args: string[]; verbatim: boolean } {
  const extension = winPath.extname(executable).toLowerCase()
  if (lookup.platform === 'win32' && (extension === '.cmd' || extension === '.bat')) {
    const line = [executable, ...args].map(quoteForCmd).join(' ')
    return {
      command: lookup.env.COMSPEC ?? 'cmd.exe',
      args: ['/d', '/s', '/c', `"${line}"`],
      verbatim: true
    }
  }
  return { command: executable, args: [...args], verbatim: false }
}

// ---- The app-server process ----

/** The app-server as the connection sees it, so tests can hand in a fake one. */
export interface CodexProcess {
  write(line: string): void
  onLine(listener: (line: string) => void): void
  onExit(listener: (error: CodexError) => void): void
  kill(): void
}

export type SpawnCodex = (executable: string, cwd: string) => CodexProcess

export const spawnCodexAppServer: SpawnCodex = (executable, cwd) => {
  const invocation = codexSpawnArgs(executable, ['app-server'], process)
  const exitListeners: ((error: CodexError) => void)[] = []
  let exited = false
  const stderr: string[] = []
  const exit = (error: CodexError): void => {
    if (exited) return
    exited = true
    for (const listener of exitListeners) listener(error)
  }
  let child: ReturnType<typeof spawn>
  try {
    child = spawn(invocation.command, invocation.args, {
      cwd,
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: invocation.verbatim,
      stdio: ['pipe', 'pipe', 'pipe']
    })
  } catch (err) {
    // Node rejects some targets before a process exists, and throws instead of
    // emitting 'error': a script Windows cannot execute directly fails with
    // EINVAL on the spot.
    throw new CodexError(
      'failed',
      'Codex kunde inte startas',
      `${String(err)}\nGäller ${executable}`
    )
  }
  const stdout = child.stdout!
  const stdin = child.stdin!
  createInterface({ input: child.stderr! }).on('line', (line) => {
    stderr.push(line)
    if (stderr.length > STDERR_LINES) stderr.shift()
  })
  const lines = createInterface({ input: stdout })
  child.on('error', (err: NodeJS.ErrnoException) => {
    const detail = `${err.name}: ${err.message}`
    if (err.code === 'ENOENT') exit(new CodexError('not-found', 'Codex hittades inte', detail))
    else if (err.code === 'EACCES' || err.code === 'EPERM') {
      exit(new CodexError('access-denied', 'Codex kunde inte startas', detail))
    } else exit(new CodexError('failed', 'Codex kunde inte startas', detail))
  })
  // 'close' rather than 'exit', so the last stderr lines are read first.
  child.on('close', (code, signal) => {
    const detail = stderr.join('\n').trim() || `codex app-server avslutades (${signal ?? code})`
    exit(new CodexError('exited', 'Codex avslutades oväntat', detail))
  })
  // A write to a process that just died fails asynchronously; 'close' reports it.
  stdin.on('error', () => undefined)
  return {
    write: (line) => {
      stdin.write(`${line}\n`)
    },
    onLine: (listener) => {
      lines.on('line', listener)
    },
    onExit: (listener) => {
      exitListeners.push(listener)
    },
    kill: () => {
      // End of input lets app-server exit by itself.
      stdin.end()
      if (exited || child.pid === undefined) return
      if (invocation.verbatim) {
        // Through cmd.exe, kill() would end only cmd.exe and leave the node
        // and codex processes under it running; end the whole tree.
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
          windowsHide: true,
          stdio: 'ignore'
        }).on('error', () => undefined)
      } else child.kill()
    }
  }
}

/**
 * Remove a session's temporary folder. On Windows the folder cannot go while
 * the process that used it is still exiting, so the removal retries for a
 * few seconds instead of failing silently at once.
 */
export function removeWorkDir(dir: string): void {
  void rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(
    () => undefined
  )
}

// ---- JSON-RPC ----

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

interface Pending {
  method: string
  resolve: (value: Json) => void
  reject: (error: CodexError) => void
  timer: ReturnType<typeof setTimeout>
}

/**
 * codex leaves out the "jsonrpc" member, so messages are told apart by which
 * of id, method, result and error they carry.
 */
export class CodexConnection {
  private readonly pending = new Map<number, Pending>()
  private nextId = 1
  private closedWith: CodexError | null = null
  private readonly notificationListeners = new Set<(method: string, params: Json) => void>()
  private rejectClosed: (error: CodexError) => void = () => undefined
  /** Rejects with why the connection closed, as soon as it does. */
  readonly closed: Promise<never>

  constructor(private readonly process: CodexProcess) {
    this.closed = new Promise<never>((_, reject) => {
      this.rejectClosed = reject
    })
    // Nobody may be waiting on it; that is not an unhandled failure.
    this.closed.catch(() => undefined)
    process.onLine((line) => this.receive(line))
    process.onExit((error) => this.close(error))
  }

  request(method: string, params: Json | null): Promise<Json> {
    if (this.closedWith) return Promise.reject(this.closedWith)
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new CodexError('timeout', 'Codex svarar inte (timeout)', `Inget svar på ${method}`))
      }, REQUEST_TIMEOUT_MS)
      this.pending.set(id, { method, resolve, reject, timer })
      this.process.write(JSON.stringify({ id, method, params }))
    })
  }

  notify(method: string): void {
    if (!this.closedWith) this.process.write(JSON.stringify({ method }))
  }

  onNotification(listener: (method: string, params: Json) => void): () => void {
    this.notificationListeners.add(listener)
    return () => this.notificationListeners.delete(listener)
  }

  close(error = new CodexError('exited', 'Codex stängdes')): void {
    if (this.closedWith) return
    this.closedWith = error
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
    this.process.kill()
    this.rejectClosed(error)
  }

  private receive(line: string): void {
    if (this.closedWith) return
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (!isRecord(message)) return
    const { id, method } = message
    if (typeof method === 'string') {
      if (typeof id === 'string' || typeof id === 'number') {
        // A server request, such as an approval. With every tool off none
        // should come; answer at once so codex never waits on one.
        this.process.write(
          JSON.stringify({
            id,
            error: { code: -32601, message: `referat hanterar inte ${method}` }
          })
        )
        return
      }
      const params = isRecord(message.params) ? message.params : {}
      for (const listener of this.notificationListeners) listener(method, params)
      return
    }
    if (typeof id !== 'number') return
    const pending = this.pending.get(id)
    if (!pending) return
    this.pending.delete(id)
    clearTimeout(pending.timer)
    if (isRecord(message.error)) {
      const text = typeof message.error.message === 'string' ? message.error.message : 'okänt fel'
      pending.reject(new CodexError('rpc', `Codex avvisade ${pending.method}`, text))
    } else pending.resolve(isRecord(message.result) ? message.result : {})
  }
}

// ---- Sessions ----

/**
 * Overrides config.toml for this thread: no MCP server of the user's, no web
 * search, no history, no `notify` program after a turn, and every switchable
 * tool off. The standard service tier is pinned too, so an organisation's
 * `service_tier = "ultrafast"` never reaches a model that lacks that tier.
 *
 * Codex still reads the user's global instructions (`$CODEX_HOME/AGENTS.md`);
 * no setting turns that off short of another CODEX_HOME, which would take the
 * login with it. The owner accepted it: it is text, not a capability.
 */
export const TEXT_ONLY_CONFIG = {
  mcp_servers: {},
  notify: [],
  web_search: 'disabled',
  service_tier: 'default',
  history: { persistence: 'none' },
  features: {
    shell_tool: false,
    unified_exec: false,
    view_image: false,
    multi_agent: false,
    goals: false,
    apps: false,
    image_generation: false,
    computer_use: false,
    browser_use: false,
    browser_use_external: false,
    in_app_browser: false,
    plugins: false,
    remote_plugin: false,
    skill_search: false,
    tool_suggest: false,
    sleep_tool: false,
    code_mode_host: false,
    hooks: false
  },
  tools: { experimental_request_user_input: { enabled: false } },
  shell_environment_policy: { inherit: 'none' }
} as const

const READ_ONLY_SANDBOX = { type: 'readOnly', networkAccess: false } as const

/** The version in initialize's userAgent, e.g. "codex_cli_rs/0.146.0 (Windows …)". */
export function codexVersionFromUserAgent(userAgent: unknown): string | null {
  if (typeof userAgent !== 'string') return null
  return /\/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(userAgent)?.[1] ?? null
}

export interface CodexConnected {
  connection: CodexConnection
  version: string | null
  workDir: string
  dispose(): void
}

/** Start an app-server in a fresh empty folder and complete the handshake. */
export async function connectCodex(
  spawnCodex: SpawnCodex = spawnCodexAppServer
): Promise<CodexConnected> {
  const executable = codexExecutable()
  const workDir = await mkdtemp(join(tmpdir(), 'referat-codex-'))
  const dispose = (): void => removeWorkDir(workDir)
  let connection: CodexConnection | undefined
  try {
    connection = new CodexConnection(spawnCodex(executable, workDir))
    const initialized = await connection.request('initialize', {
      clientInfo: { name: 'referat', title: 'referat', version: '1' },
      capabilities: null
    })
    connection.notify('initialized')
    const opened = connection
    return {
      connection: opened,
      version: codexVersionFromUserAgent(initialized.userAgent),
      workDir,
      dispose: () => {
        opened.close()
        dispose()
      }
    }
  } catch (err) {
    connection?.close()
    dispose()
    throw err
  }
}

/** Collects one turn's answer from the thread's notifications. */
function awaitTurn(
  connection: CodexConnection,
  threadId: string,
  onDelta: ((text: string) => void) | undefined
): { done: Promise<string>; stop: () => void } {
  let streamed = ''
  let final: string | null = null
  let lastError: string | null = null
  let stop = (): void => undefined
  const done = new Promise<string>((resolve, reject) => {
    stop = connection.onNotification((method, params) => {
      if (params.threadId !== undefined && params.threadId !== threadId) return
      if (method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
        streamed += params.delta
        onDelta?.(params.delta)
      } else if (method === 'item/completed' && isRecord(params.item)) {
        if (params.item.type === 'agentMessage' && typeof params.item.text === 'string') {
          final = params.item.text
        }
      } else if (method === 'error' && isRecord(params.error) && params.willRetry !== true) {
        lastError = typeof params.error.message === 'string' ? params.error.message : null
      } else if (method === 'turn/completed' && isRecord(params.turn)) {
        const { status, error } = params.turn
        if (status === 'inProgress') return
        if (status === 'completed') resolve(final ?? streamed)
        else {
          const message =
            isRecord(error) && typeof error.message === 'string' ? error.message : null
          const detail = message ?? lastError ?? `Turen avslutades med status ${String(status)}`
          reject(new CodexError('failed', 'Codex kunde inte svara', detail))
        }
      }
    })
  })
  return { done, stop }
}

class CodexSession implements AgentSession {
  constructor(
    private readonly connected: CodexConnected,
    private readonly threadId: string,
    private readonly effort: AgentSessionOptions['effort']
  ) {}

  async send(
    prompt: string,
    options: { timeoutMs: number; onDelta?: (text: string) => void }
  ): Promise<string> {
    const { connection } = this.connected
    const turn = awaitTurn(connection, this.threadId, options.onDelta)
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new CodexError('timeout', 'Codex svarar inte (timeout)')),
        options.timeoutMs
      )
    })
    // Either can settle while turn/start is still pending; the race below
    // reports it, so neither may count as unhandled meanwhile.
    timeout.catch(() => undefined)
    turn.done.catch(() => undefined)
    try {
      await connection.request('turn/start', {
        threadId: this.threadId,
        ...(this.effort ? { effort: this.effort } : {}),
        input: [{ type: 'text', text: prompt, text_elements: [] }],
        approvalPolicy: 'never',
        sandboxPolicy: READ_ONLY_SANDBOX
      })
      return await Promise.race([turn.done, timeout, connection.closed])
    } catch (err) {
      throw toAgentError(err)
    } finally {
      clearTimeout(timer)
      turn.stop()
    }
  }

  close(): void {
    this.connected.dispose()
  }
}

/** Open a Codex session: its own app-server and one ephemeral thread. */
export async function openCodexSession(
  options: AgentSessionOptions,
  spawnCodex: SpawnCodex = spawnCodexAppServer
): Promise<AgentSession> {
  let connected: CodexConnected | undefined
  try {
    connected = await connectCodex(spawnCodex)
    const model = options.model.trim()
    const started = await connected.connection.request('thread/start', {
      cwd: connected.workDir,
      ...(model ? { model } : {}),
      approvalPolicy: 'never',
      sandbox: 'read-only',
      ephemeral: true,
      developerInstructions: options.instructions,
      config: TEXT_ONLY_CONFIG
    })
    const thread = isRecord(started.thread) ? started.thread : {}
    if (typeof thread.id !== 'string') {
      throw new CodexError('rpc', 'Codex startade ingen tråd', JSON.stringify(started))
    }
    return new CodexSession(connected, thread.id, options.effort)
  } catch (err) {
    connected?.dispose()
    throw toAgentError(err)
  }
}

// ---- Errors ----

export const CODEX_LOGIN_MESSAGE = 'Codex är inte inloggat'

/** A message the user can act on, from what Codex reported. */
export function codexErrorMessage(err: CodexError): string {
  if (err.kind === 'not-found') {
    return 'Codex hittades inte. Installera om referat.'
  }
  if (err.kind === 'access-denied') {
    return 'Codex kunde inte startas — kontrollera Windows-behörigheterna'
  }
  if (err.kind === 'timeout') return 'Codex svarar inte (timeout)'

  const detail = err.detail.toLowerCase()
  if (
    detail.includes('not logged in') ||
    detail.includes('login required') ||
    detail.includes('authentication') ||
    detail.includes('unauthorized') ||
    detail.includes('401')
  ) {
    return CODEX_LOGIN_MESSAGE
  }

  if (detail.includes('ultrafast')) {
    return 'Codex fick inte använda Ultrafast för modellen — uppdatera referat, eller ange en annan modell under Inställningar → AI-tjänst'
  }

  // The API refuses the model Codex picked, e.g. a default the account has no
  // access to: {"type":"invalid_request_error","message":"The 'x' model ..."}.
  if (
    detail.includes('model') &&
    (detail.includes('invalid_request_error') ||
      detail.includes('not supported') ||
      detail.includes('does not exist'))
  ) {
    const name =
      /the '([^']+)' model/i.exec(err.detail)?.[1] ??
      /model metadata for `([^`]+)`/i.exec(err.detail)?.[1]
    return `Codex kan inte använda ${name ? `modellen ${name}` : 'modellen'} — ange en annan modell under Inställningar → AI-tjänst, eller uppdatera referat`
  }
  if (err.kind === 'exited') return 'Codex avslutades oväntat'
  return 'Codex kunde inte skapa texten'
}

export function toAgentError(err: unknown): unknown {
  if (err instanceof CodexError) return new AgentError(codexErrorMessage(err), err.detail)
  return err
}
