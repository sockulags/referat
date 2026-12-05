import { describe, expect, it, vi } from 'vitest'
import {
  CODEX_NOTIFICATIONS,
  CODEX_REQUESTS,
  CODEX_UPDATE_VERSION,
  codexUpdateAction,
  isNpmInstall,
  missingFromSchema,
  testCodex
} from './codexStatus'

type Json = Record<string, unknown>

/** Schema files shaped like `codex app-server generate-json-schema` writes them. */
function schema(
  requests: Record<string, string[]>,
  notifications: string[]
): (file: string) => unknown {
  const definitions: Json = {}
  const requestVariants = Object.entries(requests).map(([method, fields]) => {
    const name = `${method.replace(/\W/g, '_')}Params`
    definitions[name] = {
      type: 'object',
      properties: Object.fromEntries(fields.map((field) => [field, { type: 'string' }]))
    }
    return {
      type: 'object',
      properties: {
        method: { type: 'string', enum: [method] },
        params: { $ref: `#/definitions/${name}` }
      }
    }
  })
  const files: Json = {
    'ClientRequest.json': { oneOf: requestVariants, definitions },
    'ServerNotification.json': {
      oneOf: notifications.map((method) => ({
        type: 'object',
        properties: { method: { type: 'string', enum: [method] }, params: { type: 'object' } }
      }))
    }
  }
  return (file) => files[file]
}

const everything = (): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(CODEX_REQUESTS).map(([method, fields]) => [method, [...fields]])
  )

describe('missingFromSchema', () => {
  it('accepts a codex that has every method and field referat uses', () => {
    expect(missingFromSchema(schema(everything(), [...CODEX_NOTIFICATIONS, 'other']))).toEqual([])
  })

  it('names a missing field and a missing method', () => {
    const requests = everything()
    requests['thread/start'] = requests['thread/start'].filter((f) => f !== 'ephemeral')
    delete requests['account/read']
    const missing = missingFromSchema(schema(requests, [...CODEX_NOTIFICATIONS]))
    expect(missing).toEqual(['thread/start.ephemeral', 'account/read'])
  })

  it('names a notification the answer is read from', () => {
    const missing = missingFromSchema(
      schema(
        everything(),
        CODEX_NOTIFICATIONS.filter((m) => m !== 'turn/completed')
      )
    )
    expect(missing).toEqual(['turn/completed'])
  })

  it('treats schema files it cannot read as missing everything', () => {
    expect(missingFromSchema(() => undefined)).toContain('thread/start')
  })
})

describe('testCodex', () => {
  it('links to the installation and names the places it searched when Codex is missing', async () => {
    vi.stubEnv('REFERAT_CODEX_PATH', 'Z:/finns-inte/codex.exe')
    try {
      expect(await testCodex('')).toMatchObject({
        ok: false,
        message: expect.stringContaining('Codex hittades inte'),
        detail: expect.stringContaining('Z:/finns-inte/codex.exe'),
        action: { kind: 'install-codex' }
      })
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('updating Codex', () => {
  it('runs npm itself only for an npm install', () => {
    expect(isNpmInstall('C:\\Users\\x\\AppData\\Roaming\\npm\\codex.cmd')).toBe(true)
    expect(
      isNpmInstall(
        'C:\\Users\\x\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.exe'
      )
    ).toBe(true)
    expect(
      isNpmInstall('C:\\Users\\x\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe')
    ).toBe(false)
  })

  it('offers the version referat checked its fields against', () => {
    expect(codexUpdateAction('C:\\Programs\\codex.exe')).toEqual({
      kind: 'update-codex',
      command: `npm install -g @openai/codex@${CODEX_UPDATE_VERSION}`,
      canRun: false
    })
  })
})
