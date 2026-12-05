import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  mkdtemp: vi.fn(() => Promise.resolve('C:\\Temp\\referat-codex-test')),
  rm: vi.fn(() => Promise.resolve()),
  statSync: vi.fn(() => ({ isFile: () => true }))
}))

vi.mock('node:fs', () => ({ statSync: mocks.statSync }))
vi.mock('node:fs/promises', () => ({ mkdtemp: mocks.mkdtemp, rm: mocks.rm }))
vi.mock('node:os', () => ({
  tmpdir: (): string => 'C:\\Temp',
  homedir: (): string => 'C:\\Users\\x'
}))

import { AgentError } from './agent'
import {
  CodexError,
  codexErrorMessage,
  codexInstallCandidates,
  codexSpawnArgs,
  codexVersionFromUserAgent,
  openCodexSession,
  resolveCodexExecutable,
  type CodexLookup,
  type CodexProcess,
  type SpawnCodex
} from './codex'

const CODEX_EXE = 'C:\\Programs\\Codex\\bin\\codex.exe'

function lookup(overrides: Partial<CodexLookup> = {}): CodexLookup {
  return {
    platform: 'win32',
    env: {},
    home: 'C:\\Users\\x',
    isFile: () => false,
    ...overrides
  }
}

type Json = Record<string, unknown>
type TurnScript = (turn: { threadId: string; emit: (method: string, params: Json) => void }) => void

/**
 * An app-server that answers the handshake, starts thread t1, and plays a
 * script for each turn. Everything referat writes is kept in `sent`.
 */
function fakeAppServer(turns: TurnScript[] = []): {
  spawn: SpawnCodex
  sent: Json[]
  killed: () => boolean
  exit: (error: CodexError) => void
  serverRequest: (method: string) => void
  spawnedIn: () => string | undefined
} {
  const sent: Json[] = []
  let lineListener: (line: string) => void = () => undefined
  let exitListener: (error: CodexError) => void = () => undefined
  let killed = false
  let cwd: string | undefined
  const emit = (method: string, params: Json): void =>
    queueMicrotask(() => lineListener(JSON.stringify({ method, params })))
  const process: CodexProcess = {
    write: (line) => {
      const message = JSON.parse(line) as Json
      sent.push(message)
      const reply = (result: Json): void =>
        queueMicrotask(() => lineListener(JSON.stringify({ id: message.id, result })))
      switch (message.method) {
        case 'initialize':
          reply({ userAgent: 'codex_cli_rs/0.146.0 (Windows 10.0.26200; x86_64)' })
          break
        case 'thread/start':
          reply({ thread: { id: 't1' } })
          break
        case 'turn/start': {
          reply({ turn: { id: 'u1', status: 'inProgress' } })
          const script = turns.shift()
          script?.({ threadId: 't1', emit })
          break
        }
      }
    },
    onLine: (listener) => {
      lineListener = listener
    },
    onExit: (listener) => {
      exitListener = listener
    },
    kill: () => {
      killed = true
    }
  }
  return {
    spawn: (_executable, dir) => {
      cwd = dir
      return process
    },
    sent,
    killed: () => killed,
    exit: (error) => exitListener(error),
    serverRequest: (method) =>
      queueMicrotask(() => lineListener(JSON.stringify({ id: 'r1', method, params: {} }))),
    spawnedIn: () => cwd
  }
}

const answer =
  (...deltas: string[]): TurnScript =>
  ({ threadId, emit }) => {
    for (const delta of deltas) emit('item/agentMessage/delta', { threadId, delta })
    emit('item/completed', { threadId, item: { type: 'agentMessage', text: deltas.join('') } })
    emit('turn/completed', { threadId, turn: { id: 'u1', status: 'completed' } })
  }

const sentOf = (sent: Json[], method: string): Json | undefined =>
  sent.find((message) => message.method === method)?.params as Json | undefined

beforeEach(() => {
  vi.clearAllMocks()
  mocks.statSync.mockImplementation(() => ({ isFile: () => true }))
  vi.stubEnv('REFERAT_CODEX_PATH', CODEX_EXE)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('openCodexSession', () => {
  it('starts an ephemeral, read-only thread with every tool off in an empty folder', async () => {
    const server = fakeAppServer([answer('# Proto', 'koll')])
    const session = await openCodexSession(
      { model: 'gpt-5-codex', instructions: 'Bara text.' },
      server.spawn
    )
    const deltas: string[] = []
    const text = await session.send('Sammanfatta', {
      timeoutMs: 1000,
      onDelta: (d) => deltas.push(d)
    })

    expect(text).toBe('# Protokoll')
    expect(deltas).toEqual(['# Proto', 'koll'])
    expect(server.spawnedIn()).toBe('C:\\Temp\\referat-codex-test')
    expect(sentOf(server.sent, 'thread/start')).toMatchObject({
      cwd: 'C:\\Temp\\referat-codex-test',
      model: 'gpt-5-codex',
      approvalPolicy: 'never',
      sandbox: 'read-only',
      ephemeral: true,
      developerInstructions: 'Bara text.',
      config: {
        mcp_servers: {},
        web_search: 'disabled',
        service_tier: 'default',
        notify: [],
        features: { shell_tool: false, apps: false, plugins: false }
      }
    })
    expect(sentOf(server.sent, 'turn/start')).toMatchObject({
      threadId: 't1',
      input: [{ type: 'text', text: 'Sammanfatta' }],
      approvalPolicy: 'never',
      sandboxPolicy: { type: 'readOnly', networkAccess: false }
    })
    expect(server.sent.some((m) => m.method === 'initialized')).toBe(true)

    session.close()
    expect(server.killed()).toBe(true)
    expect(mocks.rm).toHaveBeenCalledWith('C:\\Temp\\referat-codex-test', {
      recursive: true,
      force: true,
      maxRetries: 20,
      retryDelay: 250
    })
  })

  it('leaves the model to Codex when none is chosen', async () => {
    const server = fakeAppServer()
    const session = await openCodexSession({ model: '  ', instructions: '' }, server.spawn)
    expect(sentOf(server.sent, 'thread/start')).not.toHaveProperty('model')
    session.close()
  })

  it('keeps the thread between turns, for follow-up questions', async () => {
    const server = fakeAppServer([answer('Ett'), answer('Två')])
    const session = await openCodexSession({ model: '', instructions: '' }, server.spawn)
    expect(await session.send('Första', { timeoutMs: 1000 })).toBe('Ett')
    expect(await session.send('Andra', { timeoutMs: 1000 })).toBe('Två')
    const turns = server.sent.filter((m) => m.method === 'turn/start')
    expect(turns.map((m) => (m.params as Json).threadId)).toEqual(['t1', 't1'])
    expect(server.sent.filter((m) => m.method === 'thread/start')).toHaveLength(1)
    session.close()
  })

  it("reports a failed turn with Codex's own error as detail", async () => {
    const server = fakeAppServer([
      ({ threadId, emit }) =>
        emit('turn/completed', {
          threadId,
          turn: { id: 'u1', status: 'failed', error: { message: 'Not logged in' } }
        })
    ])
    const session = await openCodexSession({ model: '', instructions: '' }, server.spawn)
    const failure = session.send('x', { timeoutMs: 1000 })
    await expect(failure).rejects.toBeInstanceOf(AgentError)
    await expect(failure).rejects.toMatchObject({
      message: 'Codex är inte inloggat — kör codex login',
      detail: 'Not logged in'
    })
    session.close()
  })

  it('fails a turn at once when the app-server exits', async () => {
    const server = fakeAppServer([
      () => server.exit(new CodexError('exited', 'Codex avslutades oväntat', 'panic'))
    ])
    const session = await openCodexSession({ model: '', instructions: '' }, server.spawn)
    await expect(session.send('x', { timeoutMs: 60_000 })).rejects.toMatchObject({
      message: 'Codex avslutades oväntat',
      detail: 'panic'
    })
  })

  it('declines a request from the server instead of leaving Codex waiting', async () => {
    const server = fakeAppServer([
      ({ threadId, emit }) => {
        server.serverRequest('item/commandExecution/requestApproval')
        answer('Klart')({ threadId, emit })
      }
    ])
    const session = await openCodexSession({ model: '', instructions: '' }, server.spawn)
    expect(await session.send('x', { timeoutMs: 1000 })).toBe('Klart')
    expect(server.sent).toContainEqual(
      expect.objectContaining({ id: 'r1', error: expect.objectContaining({ code: -32601 }) })
    )
    session.close()
  })

  it('names the places it searched when Codex is not installed', async () => {
    mocks.statSync.mockImplementation(() => {
      throw new Error('ENOENT')
    })
    const server = fakeAppServer()
    await expect(
      openCodexSession({ model: '', instructions: '' }, server.spawn)
    ).rejects.toMatchObject({
      message: expect.stringContaining('Codex hittades inte'),
      detail: expect.stringContaining(CODEX_EXE)
    })
    expect(server.spawnedIn()).toBeUndefined()
  })
})

describe('codexVersionFromUserAgent', () => {
  it('reads the version initialize reports', () => {
    expect(codexVersionFromUserAgent('codex_cli_rs/0.146.0 (Windows 10.0.26200; x86_64)')).toBe(
      '0.146.0'
    )
    expect(codexVersionFromUserAgent('codex/0.167.0-alpha.1')).toBe('0.167.0-alpha.1')
    expect(codexVersionFromUserAgent(undefined)).toBeNull()
  })
})

describe('resolveCodexExecutable', () => {
  it('finds the Windows installer location when PATH does not carry it', () => {
    const installed = 'C:\\Users\\x\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe'
    const resolved = resolveCodexExecutable(
      lookup({
        env: { PATH: 'C:\\windows\\system32', PATHEXT: '.EXE;.CMD' },
        isFile: (path) => path === installed
      })
    )
    expect(resolved).toEqual({ executable: installed })
  })

  it('prefers PATH over the install locations', () => {
    const onPath = 'D:\\tools\\codex.exe'
    const resolved = resolveCodexExecutable(
      lookup({ env: { PATH: 'D:\\tools', PATHEXT: '.EXE' }, isFile: () => true })
    )
    expect(resolved).toEqual({ executable: onPath })
  })

  it('honours an explicit override and reports it alone when it is wrong', () => {
    const env = { REFERAT_CODEX_PATH: 'E:\\custom\\codex.exe', PATH: 'D:\\tools' }
    expect(resolveCodexExecutable(lookup({ env, isFile: () => true }))).toEqual({
      executable: 'E:\\custom\\codex.exe'
    })
    expect(resolveCodexExecutable(lookup({ env, isFile: () => false }))).toEqual({
      searched: ['E:\\custom\\codex.exe']
    })
  })

  it('names the install locations it tried when nothing is found', () => {
    const resolved = resolveCodexExecutable(lookup({ env: { PATH: 'C:\\windows' } }))
    expect(resolved).toEqual({ searched: codexInstallCandidates(lookup()) })
  })

  it('reaches a Homebrew install on macOS', () => {
    const resolved = resolveCodexExecutable(
      lookup({
        platform: 'darwin',
        home: '/Users/x',
        env: { PATH: '/usr/bin' },
        isFile: (path) => path === '/opt/homebrew/bin/codex'
      })
    )
    expect(resolved).toEqual({ executable: '/opt/homebrew/bin/codex' })
  })
})

describe('codexSpawnArgs', () => {
  it('runs a real executable directly', () => {
    expect(codexSpawnArgs(CODEX_EXE, ['exec', '-'], { platform: 'win32', env: {} })).toEqual({
      command: CODEX_EXE,
      args: ['exec', '-'],
      verbatim: false
    })
  })

  it('routes a Windows shim through cmd.exe, which Node cannot spawn directly', () => {
    const shim = 'C:\\Users\\x\\AppData\\Roaming\\npm\\codex.cmd'
    expect(
      codexSpawnArgs(shim, ['exec', '--config', 'web_search="disabled"'], {
        platform: 'win32',
        env: {}
      })
    ).toEqual({
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', `""${shim}" "exec" "--config" "web_search=\\"disabled\\"""`],
      verbatim: true
    })
  })

  it('leaves a .cmd suffix alone off Windows', () => {
    const result = codexSpawnArgs('/usr/local/bin/codex.cmd', ['exec'], {
      platform: 'linux',
      env: {}
    })
    expect(result.command).toBe('/usr/local/bin/codex.cmd')
    expect(result.verbatim).toBe(false)
  })
})

describe('codexErrorMessage', () => {
  it('maps authentication failures to an actionable Swedish message', () => {
    const err = new CodexError('failed', 'exit 1', 'Authentication required')
    expect(codexErrorMessage(err)).toBe('Codex är inte inloggat — kör codex login')
  })

  // What a Codex CLI printed when its default model was refused.
  it('names the model the API refused', () => {
    const detail = [
      'warning: Model metadata for `gpt-6-luna` not found. Defaulting to fallback metadata',
      'ERROR: {"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6-luna\' model is not supported when using Codex with a ChatGPT account."}}'
    ].join('\n')
    const message = codexErrorMessage(new CodexError('failed', 'exit 1', detail))
    expect(message).toContain('modellen gpt-6-luna')
    expect(message).toContain('Inställningar → AI-tjänst')
  })

  it('points to an update when the organisation tier reaches the API', () => {
    const detail =
      'ERROR: {"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The \'gpt-6-luna\' model does not support the \'ultrafast\' service tier."}}'
    expect(codexErrorMessage(new CodexError('failed', 'exit 1', detail))).toContain(
      'uppdatera Codex'
    )
  })

  it('distinguishes missing and inaccessible executables', () => {
    expect(codexErrorMessage(new CodexError('not-found', 'missing'))).toContain(
      'Codex hittades inte'
    )
    expect(codexErrorMessage(new CodexError('access-denied', 'denied'))).toContain(
      'Windows-behörigheterna'
    )
  })
})
