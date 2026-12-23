import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

vi.mock('electron', () => ({
  app: { getPath: (): string => 'C:/Temp', getVersion: (): string => '0' },
  BrowserWindow: {}
}))

import {
  CLAUDE_RUNTIME_INTEGRITY,
  CLAUDE_RUNTIME_PACKAGE,
  CLAUDE_RUNTIME_VERSION,
  claudeRuntimeUrl,
  matchesIntegrity
} from './claudeRuntime'

const root = join(__dirname, '..', '..')
const json = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(root, file), 'utf8')) as Record<string, unknown>

describe('the Claude Code program referat downloads', () => {
  it('is the build of the SDK version referat ships', () => {
    const dependencies = json('package.json').dependencies as Record<string, string>
    expect(dependencies['@anthropic-ai/claude-agent-sdk']).toBe(CLAUDE_RUNTIME_VERSION)
  })

  it('is checked against the integrity npm recorded in the lockfile', () => {
    const packages = json('package-lock.json').packages as Record<string, Record<string, string>>
    const locked = packages[`node_modules/${CLAUDE_RUNTIME_PACKAGE}`]
    expect(locked.version).toBe(CLAUDE_RUNTIME_VERSION)
    expect(locked.integrity).toBe(CLAUDE_RUNTIME_INTEGRITY)
    expect(locked.resolved).toBe(claudeRuntimeUrl())
  })

  it('matches only the exact bytes', () => {
    const digest = createHash('sha512').update('claude').digest('base64')
    expect(matchesIntegrity(digest, `sha512-${digest}`)).toBe(true)
    expect(matchesIntegrity(digest, CLAUDE_RUNTIME_INTEGRITY)).toBe(false)
  })
})
