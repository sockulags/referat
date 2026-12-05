import { afterAll, describe, expect, it, vi } from 'vitest'
import { app } from 'electron'
import { join } from 'node:path'
import { rmSync, writeFileSync } from 'node:fs'
import { getSettings, getSummaryConfig } from './settings'

// Its own file: settings are read once per process, so the stored file has
// to be in place before anything loads them.
vi.mock('electron', async () => {
  const { mkdtempSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(join(tmpdir(), 'referat-settings-migration-'))
  return {
    app: { getPath: (): string => dir },
    safeStorage: {
      isEncryptionAvailable: (): boolean => true,
      encryptString: (plain: string): Buffer => Buffer.from(plain),
      decryptString: (value: Buffer): string => value.toString()
    }
  }
})

const userData = app.getPath('userData')

afterAll(() => {
  rmSync(userData, { recursive: true, force: true })
})

describe('the Codex CLI choice from before 0.15', () => {
  it('becomes Codex through the app-server with the same model', () => {
    writeFileSync(
      join(userData, 'settings.json'),
      JSON.stringify({
        summary: {
          preset: 'codex',
          backend: 'codex-cli',
          apiFlavor: 'openai-compatible',
          baseUrl: '',
          model: 'gpt-5-codex'
        }
      })
    )

    expect(getSettings().summary).toMatchObject({ preset: 'codex', backend: 'codex' })
    expect(getSummaryConfig()).toMatchObject({ backend: 'codex', model: 'gpt-5-codex' })
  })
})
