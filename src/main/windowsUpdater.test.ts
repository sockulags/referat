import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWindowsUpdater, readPublisher } from './windowsUpdater'

const { execute, read, install } = vi.hoisted(() => ({
  execute: vi.fn(),
  read: vi.fn(),
  install: vi.fn((options: object) => !!options)
}))

vi.mock('node:child_process', () => ({ execFileSync: execute }))
vi.mock('node:fs', () => ({ readFileSync: read }))
vi.mock('electron-updater', () => ({
  NsisUpdater: class {
    installerPath = "C:\\User's Files\\setup.exe"
    doInstall(options: object): boolean {
      return install(options)
    }
    quitAndInstall(silent: boolean): boolean {
      return this.doInstall({ silent })
    }
  }
}))

const subject = 'CN=Åke AB, O=Åke AB, C=SE'
const config = 'publisherName:\n  - ' + subject

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('Windows updates', () => {
  it.each([
    '',
    '{}',
    'publisherName: null',
    'publisherName: []',
    'publisherName: [Åke]',
    config + '\n  - other'
  ])('rejects missing or ambiguous publisher in %j', (yaml) =>
    expect(() => readPublisher(yaml)).toThrow()
  )

  function updater(): ReturnType<typeof createWindowsUpdater> {
    vi.stubGlobal('process', { ...process, resourcesPath: '/packaged/resources' })
    vi.stubEnv('SystemRoot', 'C:\\Windows')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    read.mockReturnValue(config)
    return createWindowsUpdater()
  }

  it.each([true, false])('checks the final installer before install (silent=%s)', (silent) => {
    execute.mockReturnValue('verified\r\n')
    const instance = updater()
    expect(instance.disableWebInstaller).toBe(true)
    instance.quitAndInstall(silent)
    const [, args, options] = execute.mock.calls[0]
    expect(args.join(' ')).not.toContain(subject)
    expect(args.join(' ')).not.toContain("User's Files")
    expect(args.join(' ')).toContain('Get-AuthenticodeSignature')
    expect(options.env.REFERAT_INSTALLER).toBe("C:\\User's Files\\setup.exe")
    expect(options.env.REFERAT_PUBLISHER).toBe(subject)
    expect(install).toHaveBeenCalledWith({ silent })
  })

  it('blocks empty output, unexpected output and verifier errors, including cached downloads', () => {
    const instance = updater()
    execute
      .mockReturnValueOnce('')
      .mockReturnValueOnce('unverified')
      .mockImplementationOnce(() => {
        throw new Error('timeout')
      })
    instance.quitAndInstall()
    instance.quitAndInstall(true)
    instance.quitAndInstall()
    expect(install).not.toHaveBeenCalled()
  })
})
