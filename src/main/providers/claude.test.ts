import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Options, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'

const mocks = vi.hoisted(() => ({
  installed: vi.fn(() => true),
  install: vi.fn(async () => {}),
  mkdtemp: vi.fn(() => Promise.resolve('C:\\Temp\\referat-claude-test')),
  rm: vi.fn(() => Promise.resolve())
}))

vi.mock('../claudeRuntime', () => ({
  isClaudeRuntimeInstalled: mocks.installed,
  installClaudeRuntime: mocks.install,
  claudeExecutablePath: (): string => 'C:\\local-ai\\claude-0.3.316\\claude.exe'
}))
vi.mock('node:fs/promises', () => ({ mkdtemp: mocks.mkdtemp, rm: mocks.rm }))

import { AgentError } from './agent'
import {
  isLoginFailure,
  openClaudeSession,
  prepareClaudeForRecording,
  testClaude,
  type ClaudeQuery,
  type QueryFunction
} from './claude'

type Reply = (prompt: string) => SDKMessage[]

const init = { type: 'system', subtype: 'init', claude_code_version: '2.1.330' } as SDKMessage
const delta = (text: string): SDKMessage =>
  ({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }
  }) as unknown as SDKMessage
const success = (result: string): SDKMessage =>
  ({ type: 'result', subtype: 'success', is_error: false, result }) as unknown as SDKMessage
const apiError = (result: string): SDKMessage =>
  ({ type: 'result', subtype: 'success', is_error: true, result }) as unknown as SDKMessage

/** A Query that answers each user message with the messages `reply` gives. */
function fakeQuery(replies: Reply[]): {
  create: QueryFunction
  options: () => Options
  closed: () => boolean
  prompts: string[]
} {
  let options: Options | undefined
  let closed = false
  const prompts: string[] = []
  const create: QueryFunction = ({ prompt, options: given }) => {
    options = given
    async function* messages(): AsyncGenerator<SDKMessage> {
      let first = true
      for await (const message of prompt as AsyncIterable<SDKUserMessage>) {
        const text = String(message.message.content)
        prompts.push(text)
        if (first) yield init
        first = false
        const reply = replies.shift()
        if (!reply) return
        yield* reply(text)
      }
    }
    const iterable = messages()
    const query: ClaudeQuery = {
      [Symbol.asyncIterator]: () => iterable,
      accountInfo: () => Promise.resolve({ email: 'anna@example.com' }),
      supportedModels: () =>
        Promise.resolve([{ value: 'sonnet' }, { value: 'opus' }] as Awaited<
          ReturnType<ClaudeQuery['supportedModels']>
        >),
      close: () => {
        closed = true
      }
    }
    return query
  }
  return { create, options: () => options!, closed: () => closed, prompts }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.installed.mockReturnValue(true)
})

it('prepares an installed Claude runtime once without sending any prompts', async () => {
  const fake = fakeQuery([])
  mocks.installed.mockReturnValue(false)
  await prepareClaudeForRecording(fake.create)
  expect(mocks.install).not.toHaveBeenCalled()
  expect(mocks.mkdtemp).not.toHaveBeenCalled()
  mocks.installed.mockReturnValue(true)
  await Promise.all([
    prepareClaudeForRecording(fake.create),
    prepareClaudeForRecording(fake.create)
  ])
  expect(mocks.mkdtemp).toHaveBeenCalledOnce()
  expect(fake.closed()).toBe(true)
  expect(fake.prompts).toEqual([])
})

describe('openClaudeSession', () => {
  it('runs with no tools, settings, MCP servers or stored session, in an empty folder', async () => {
    const fake = fakeQuery([() => [delta('# Proto'), delta('koll'), success('# Protokoll')]])
    const session = await openClaudeSession(
      { model: 'sonnet', effort: 'high', instructions: 'Bara text.' },
      fake.create
    )
    const deltas: string[] = []
    const text = await session.send('Sammanfatta', {
      timeoutMs: 1000,
      onDelta: (d) => deltas.push(d)
    })

    expect(text).toBe('# Protokoll')
    expect(deltas).toEqual(['# Proto', 'koll'])
    expect(fake.options()).toMatchObject({
      cwd: 'C:\\Temp\\referat-claude-test',
      pathToClaudeCodeExecutable: 'C:\\local-ai\\claude-0.3.316\\claude.exe',
      model: 'sonnet',
      effort: 'high',
      systemPrompt: 'Bara text.',
      tools: [],
      allowedTools: [],
      mcpServers: {},
      strictMcpConfig: true,
      settingSources: [],
      extraArgs: {},
      permissionMode: 'dontAsk',
      persistSession: false
    })
    const decision = await fake.options().canUseTool!('Bash', {}, {
      signal: new AbortController().signal
    } as Parameters<NonNullable<Options['canUseTool']>>[2])
    expect(decision?.behavior).toBe('deny')

    session.close()
    expect(fake.closed()).toBe(true)
    expect(mocks.rm).toHaveBeenCalledWith('C:\\Temp\\referat-claude-test', {
      recursive: true,
      force: true,
      maxRetries: 20,
      retryDelay: 250
    })
  })

  it('leaves the model to Claude when none is chosen', async () => {
    const fake = fakeQuery([() => [success('OK')]])
    const session = await openClaudeSession({ model: '', instructions: '' }, fake.create)
    await session.send('x', { timeoutMs: 1000 })
    expect(fake.options()).not.toHaveProperty('model')
    session.close()
  })

  it('answers follow-ups in the same session', async () => {
    const fake = fakeQuery([() => [success('Ett')], () => [success('Två')]])
    const session = await openClaudeSession({ model: '', instructions: '' }, fake.create)
    expect(await session.send('Första', { timeoutMs: 1000 })).toBe('Ett')
    expect(await session.send('Andra', { timeoutMs: 1000 })).toBe('Två')
    expect(fake.prompts).toEqual(['Första', 'Andra'])
    session.close()
  })

  it('turns a missing login into an action the user can take', async () => {
    const fake = fakeQuery([() => [apiError('Not logged in · Please run /login')]])
    const session = await openClaudeSession({ model: '', instructions: '' }, fake.create)
    const failure = session.send('x', { timeoutMs: 1000 })
    await expect(failure).rejects.toBeInstanceOf(AgentError)
    await expect(failure).rejects.toMatchObject({ message: 'Logga in i Claude Code' })
    session.close()
  })

  it('refuses a turn after the session is closed', async () => {
    const fake = fakeQuery([])
    const session = await openClaudeSession({ model: '', instructions: '' }, fake.create)
    session.close()
    await expect(session.send('x', { timeoutMs: 1000 })).rejects.toBeInstanceOf(AgentError)
  })

  it('fetches the matching Claude runtime for a saved backend after an upgrade', async () => {
    mocks.installed.mockReturnValue(false)
    const fake = fakeQuery([])
    const session = await openClaudeSession({ model: '', instructions: '' }, fake.create)
    expect(mocks.install).toHaveBeenCalledOnce()
    session.close()
  })
})

describe('testClaude', () => {
  it('reports the version, account and models', async () => {
    const fake = fakeQuery([() => [success('OK')]])
    expect(await testClaude('', fake.create)).toMatchObject({
      ok: true,
      version: '2.1.330',
      account: 'anna@example.com',
      models: [{ id: 'sonnet' }, { id: 'opus' }]
    })
  })

  it('offers the download when the program is missing', async () => {
    mocks.installed.mockReturnValue(false)
    expect(await testClaude('', fakeQuery([]).create)).toMatchObject({
      ok: false,
      action: { kind: 'download-claude' }
    })
  })

  it('offers the login when Claude Code has none', async () => {
    const fake = fakeQuery([() => [apiError('Invalid API key · Please run /login')]])
    expect(await testClaude('', fake.create)).toMatchObject({
      ok: false,
      message: 'Logga in i Claude Code',
      action: { kind: 'claude-login' }
    })
  })
})

describe('isLoginFailure', () => {
  it('does not take an ordinary failure for a login problem', () => {
    expect(isLoginFailure('overloaded_error')).toBe(false)
    expect(isLoginFailure('Not logged in')).toBe(true)
  })
})
