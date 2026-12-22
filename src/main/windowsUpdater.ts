import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NsisUpdater } from 'electron-updater'
import type { InstallOptions } from 'electron-updater/out/BaseUpdater'
import { load } from 'js-yaml'
import verify from './authenticode.ps1?raw'

// electron-updater skips signature verification if publisherName is absent.
// Only a release build with the full, validated Windows subject may update.
export function readPublisher(config: string): string {
  const { publisherName } = load(config) as { publisherName?: unknown }
  const subject = Array.isArray(publisherName) && publisherName.length === 1 && publisherName[0]
  if (typeof subject !== 'string' || !/^CN=.+, .+=.+$/u.test(subject)) {
    throw new Error('Expected one full Windows publisher subject')
  }
  return subject
}

class WindowsUpdater extends NsisUpdater {
  constructor(private readonly publisher: string) {
    super()
    this.disableWebInstaller = true
  }

  // Retain electron-updater's download checks. Its cache can skip them,
  // so check the final file again on both restart and silent install on quit.
  // doInstall is synchronous because the app may already be quitting.
  protected override doInstall(options: InstallOptions): boolean {
    const installer = this.installerPath
    if (!installer || !process.env.SystemRoot) return false
    const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
    try {
      // Pass both inputs as data, never interpolate them into PowerShell source.
      const result = execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', verify], {
        env: { ...process.env, REFERAT_INSTALLER: installer, REFERAT_PUBLISHER: this.publisher },
        windowsHide: true,
        timeout: 15_000,
        encoding: 'utf8'
      })
      if (result.trim() === 'verified') return super.doInstall(options)
    } catch {
      // A missing verifier, timeout or execution error must block installation.
    }
    console.error('[updater] Windows signature verification failed, skipping installation')
    return false
  }
}

export function createWindowsUpdater(): NsisUpdater {
  const config = readFileSync(join(process.resourcesPath, 'app-update.yml'), 'utf8')
  return new WindowsUpdater(readPublisher(config))
}
