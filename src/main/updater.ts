// Silent auto-updates via electron-updater + GitHub Releases.
//
// Design goals (maintenance mode): invisible and never in the way. We check for
// updates 30s after the app is ready — so startup stays snappy — and then every
// 4 hours. Found updates download automatically and install on the next quit;
// a finished download also nudges the renderer so it can offer a calm "restart
// now" toast. Every failure is swallowed to a log line: a flaky network or a
// missing release must never surface an error to the user.

import { app } from 'electron'
import type { BrowserWindow } from 'electron'
import { is } from '@electron-toolkit/utils'
import { autoUpdater } from 'electron-updater'
import type { AppUpdater } from 'electron-updater'
import { createWindowsUpdater } from './windowsUpdater'
import { IPC } from './ipc'

const FIRST_CHECK_DELAY_MS = 30_000
const RECHECK_INTERVAL_MS = 4 * 60 * 60 * 1000 // 4 hours

function log(message: string, error?: unknown): void {
  // Update problems are logged, never shown. Keep this the only output path.
  if (error !== undefined) console.error(`[updater] ${message}`, error)
  else console.log(`[updater] ${message}`)
}

let updater: AppUpdater | undefined

function checkQuietly(): void {
  updater?.checkForUpdates().catch((error) => log('check failed', error))
}

/**
 * Wire up the auto-updater. Safe to call unconditionally: it no-ops in dev and
 * when the app is not packaged — there is no installer to replace and no
 * `app-update.yml` to read, so a real check would only throw.
 */
export function initAutoUpdater(getWindow: () => BrowserWindow | null): void {
  if (is.dev || !app.isPackaged) {
    log('disabled (dev or not packaged)')
    return
  }

  try {
    updater = process.platform === 'win32' ? createWindowsUpdater() : autoUpdater
  } catch (error) {
    log('disabled (missing or invalid Windows publisher)', error)
    return
  }
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = true
  // We handle our own quiet logging; silence electron-updater's default logger.
  updater.logger = null

  updater.on('error', (error) => log('error event', error))
  updater.on('update-downloaded', (info) => {
    log(`version ${info.version} downloaded and staged`)
    const win = getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC.updateDownloaded, { version: info.version })
    }
  })

  setTimeout(checkQuietly, FIRST_CHECK_DELAY_MS)
  setInterval(checkQuietly, RECHECK_INTERVAL_MS)
}

/**
 * Quit and install the downloaded update now (invoked by the toast action).
 */
export function installUpdateNow(): void {
  try {
    updater?.quitAndInstall()
  } catch (error) {
    log('quitAndInstall failed', error)
  }
}
