import { disposeLab } from './tinyLab'
import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  nativeImage,
  session,
  desktopCapturer,
  ipcMain
} from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { registerIpcHandlers } from './ipcHandlers'
import { handleMediaRequests, registerMediaScheme } from './media'
import {
  migrateSpeechComponents,
  stopAllLocalAiComponents,
  updateLocalAiComponents
} from './localAiComponents'
import { openExternalSafe } from './security'
import { clearInterruptedImports } from './mediaImport'
import { recoverPipeline } from './pipeline'
import { activeRecordingIds, isRecordingActive } from './storage'
import { getSettings } from './settings'
import { startedHidden } from './background'
import { watchCalls } from './callDetection'
import {
  observeCalendarCalls,
  getCalendarSnapshot,
  keepCalendarRecording,
  setCalendarMeetingRecorded,
  watchCalendar
} from './calendar'
import type {
  CalendarEvent,
  CalendarRecordingEnd,
  CalendarRecordingEvent,
  CallApp
} from '../shared/types'
import { initAutoUpdater, installUpdateNow } from './updater'
import { IPC } from './ipc'
import {
  applyDictationSettings,
  speechTranscriptionUrl,
  onOpenDictationSettings,
  isDictationRunning,
  restartDictationAfterUpdate,
  shutdownDictation
} from './dictationService'
import { shareTranscriptionWith } from './providers/transcription'
import { readViskaConfig, runViskaImport, viskaConfigPath } from './viskaImport'
import { mergeImportedDictation, recordViskaImport } from './settings'
import { addGlossaryEntry } from './glossary'
import { applyNativeTheme, titleBarOverlay, trackTitleBar } from './titleBar'
import { closeQuestionSession } from './questions'

// Test hook: E2E harnesses point userData at a scratch directory so runs are
// isolated and repeatable. Also keeps `electron out/main` dev runs from
// sharing %APPDATA%\Electron with other dev apps.
if (process.env['REFERAT_USER_DATA']) {
  app.setPath('userData', process.env['REFERAT_USER_DATA'])
}

// One referat at a time. A second start, say from the Start menu while referat
// sits in the tray, shows the running one instead of starting another next to
// it. The lock follows userData, so isolated E2E runs do not collide.
if (!app.requestSingleInstanceLock()) {
  app.exit(0)
}
app.on('second-instance', () => restoreWindow())

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
/** True until the first window has decided whether to show itself. */
let hiddenStart = startedHidden()

function restoreWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  tray?.setToolTip('referat')
}

const CALL_TITLES: Record<CallApp, string> = {
  teams: 'Ett Teams-möte har börjat',
  zoom: 'Ett Zoom-möte har börjat',
  browser: 'Ett möte i webbläsaren har börjat'
}

/**
 * Tell the app a call started, so Home can offer to record it, and show a
 * notification when the window is not in front. Clicking it brings referat
 * up with the offer.
 */
function announceCall(callApp: CallApp): void {
  if (getCalendarSnapshot()?.offer?.app === callApp) return
  mainWindow?.webContents.send(IPC.callDetected, { app: callApp, active: true })
  const inFront = mainWindow?.isVisible() && mainWindow.isFocused()
  if (inFront || !Notification.isSupported()) return
  const notification = new Notification({
    title: CALL_TITLES[callApp],
    body: 'På Hem kan du starta en inspelning manuellt.'
  })
  notification.on('click', () => restoreWindow())
  notification.show()
}

/**
 * A ticked calendar meeting has started: bring referat up without taking the
 * focus from the meeting, so the recording and its consent reminder are in
 * view, and tell the window to record.
 */
function recordCalendarMeeting(e: CalendarRecordingEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow()
  const win = mainWindow
  if (!win) return
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.showInactive()
  const send = (): void => win.webContents.send(IPC.calendarRecordingDue, e)
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
  else send()
  if (!Notification.isSupported()) return
  const notification = new Notification({
    title: `referat spelar in ”${e.title}”`,
    body: 'Mötet du bockade i har börjat. Berätta för deltagarna att det spelas in.'
  })
  notification.on('click', () => restoreWindow())
  notification.show()
}

/**
 * Notifications with buttons answer through their events, which stop firing
 * once the object is garbage collected; these are held until they close.
 */
const openNotifications = new Set<Notification>()

function showNotification(
  options: Electron.NotificationConstructorOptions,
  onAction?: (index: number) => void
): void {
  if (!Notification.isSupported()) return
  const notification = new Notification(options)
  openNotifications.add(notification)
  notification.on('click', () => restoreWindow())
  if (onAction) notification.on('action', (details) => onAction(details.actionIndex))
  notification.on('close', () => openNotifications.delete(notification))
  notification.show()
}

/** A minute before a ticked meeting starts, with a button that skips this occurrence. */
function remindCalendarMeeting(event: CalendarEvent): void {
  const title = event.subject || 'Mötet'
  showNotification(
    {
      title: `”${title}” spelas in om 1 min`,
      body: 'referat startar inspelningen när mötet börjar.',
      actions: [{ type: 'button', text: 'Hoppa över' }]
    },
    () => setCalendarMeetingRecorded(event, false)
  )
}

/** Passes on what to do now that a calendar recording's meeting is over, and asks with a notification. */
function endCalendarRecording(e: CalendarRecordingEnd): void {
  mainWindow?.webContents.send(IPC.calendarRecordingEnd, e)
  if (e.state === 'stop' && e.callEnded) {
    showNotification({
      title: 'Inspelningen stoppades',
      body: 'Samtalet använder inte längre mikrofonen.'
    })
  }
  if (e.state === 'overtime' || e.state === 'uncertain') {
    showNotification({
      title: 'Inspelningen fortsätter',
      body:
        e.state === 'overtime'
          ? 'Kalendertiden är slut. Inspelningen följer fortfarande samtalet.'
          : 'Det går inte att följa samtalet just nu. Kontrollera inspelningen i referat.'
    })
  }
  if (e.state !== 'ask') return
  showNotification(
    {
      title: 'Mötet är slut – stoppa inspelningen?',
      body: `”${e.title}” är slut. Inspelningen stoppas av sig själv om 5 minuter.`,
      actions: [
        { type: 'button', text: 'Stoppa' },
        { type: 'button', text: 'Fortsätt' }
      ]
    },
    (index) => {
      if (!activeRecordingIds().includes(e.meetingId)) return
      if (index === 0) {
        mainWindow?.webContents.send(IPC.calendarRecordingEnd, {
          state: 'stop',
          meetingId: e.meetingId
        })
      } else {
        keepCalendarRecording(e.meetingId)
        mainWindow?.webContents.send(IPC.calendarRecordingEnd, {
          state: 'kept',
          meetingId: e.meetingId
        })
      }
    }
  )
}

function ensureTray(): void {
  if (tray) return
  const image = nativeImage.createFromPath(icon)
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image)
  tray.setToolTip('referat')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Öppna referat', click: () => restoreWindow() },
      { type: 'separator' },
      {
        label: 'Avsluta',
        click: () => {
          isQuitting = true
          app.quit()
        }
      }
    ])
  )
  tray.on('click', () => restoreWindow())
}

function createWindow(): void {
  applyNativeTheme()
  const overlay = titleBarOverlay()
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    // referat draws the top strip itself; Windows keeps drawing the window
    // buttons (and snap layouts) on top of it, in the app's colours.
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay,
    backgroundColor: overlay.color,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true
    }
  })
  trackTitleBar(mainWindow)

  mainWindow.on('ready-to-show', () => {
    // Started by the login item: stay in the tray until the user opens it.
    if (!hiddenStart) mainWindow?.show()
    hiddenStart = false
  })

  // While a recording is active, or when the user wants referat in the
  // background, closing hides to the tray instead of quitting.
  mainWindow.on('close', (event) => {
    if (isQuitting) return
    const recording = isRecordingActive()
    if (recording || getSettings().runInBackground) {
      event.preventDefault()
      mainWindow?.hide()
      ensureTray()
      tray?.setToolTip(recording ? 'referat – inspelning pågår' : 'referat körs i bakgrunden')
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    openExternalSafe(details.url)
    return { action: 'deny' }
  })

  // The app is a single local page; any main-frame navigation is hostile.
  mainWindow.webContents.on('render-process-gone', disposeLab)
  mainWindow.webContents.on('destroyed', disposeLab)
  mainWindow.webContents.on('did-start-loading', disposeLab)
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/**
 * Grant the renderer's getDisplayMedia({audio,video}) request access to system
 * audio via WASAPI loopback on Windows. We auto-pick the first screen source.
 */
function registerDisplayMediaHandler(): void {
  session.defaultSession.setDisplayMediaRequestHandler(
    (_request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => {
          if (sources.length === 0) {
            // No screen available: deny by returning an empty selection.
            callback({})
            return
          }
          callback({ video: sources[0], audio: 'loopback' })
        })
        .catch(() => callback({}))
    },
    { useSystemPicker: false }
  )
}

registerMediaScheme()

app.whenReady().then(() => {
  // Must match the installer's appId (electron-builder.yml): Windows only shows
  // notifications for an id a Start menu shortcut registered.
  electronApp.setAppUserModelId('se.lucasskog.referat')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerDisplayMediaHandler()
  registerIpcHandlers()
  handleMediaRequests()
  ensureTray()
  clearInterruptedImports()
  recoverPipeline()

  createWindow()

  // before-quit sets isQuitting only if the verified update starts a restart.
  ipcMain.handle(IPC.installUpdateNow, installUpdateNow)

  // An isolated development walkthrough must never inspect real microphone use.
  const callFixture =
    !app.isPackaged && process.env.REFERAT_USER_DATA ? process.env.REFERAT_CALL_FIXTURE : undefined
  watchCalls({
    fixture: callFixture,
    enabled: () => getSettings().detectCalls,
    recording: isRecordingActive,
    onSample: (calls) => {
      const offer = observeCalendarCalls(calls, activeRecordingIds(), endCalendarRecording)
      if (offer && !mainWindow?.isFocused()) {
        showNotification({
          title: 'Bekräfta kalendermöte',
          body: 'Kontrollera mötet på Hem eller i Kalender innan du spelar in.'
        })
      }
    },
    onStart: (callApp) => announceCall(callApp),
    onEnd: (callApp) =>
      mainWindow?.webContents.send(IPC.callDetected, { app: callApp, active: false })
  })

  watchCalendar({
    testing: !!callFixture,
    recording: isRecordingActive,
    activeRecordingIds,
    onDue: recordCalendarMeeting,
    onRemind: remindCalendarMeeting,
    onEnd: endCalendarRecording
  })

  // Background auto-updates. No-ops in dev / when not packaged.
  initAutoUpdater(() => mainWindow)

  // With dictation running, meetings use its model instead of a second one.
  shareTranscriptionWith(speechTranscriptionUrl)

  // A notification from dictation opens its settings.
  onOpenDictationSettings(() => {
    restoreWindow()
    const contents = mainWindow?.webContents
    if (!contents) return
    const open = (): void => contents.send(IPC.openDictationSettings)
    if (contents.isLoading()) contents.once('did-finish-load', open)
    else open()
  })

  // Someone coming from Viska keeps their dictation settings and words.
  try {
    const imported = runViskaImport({
      alreadyDone: () => getSettings().viskaImport !== null,
      read: () => readViskaConfig(viskaConfigPath()),
      saveDictation: mergeImportedDictation,
      addTerm: (canonical, heard) => void addGlossaryEntry(canonical, heard),
      record: recordViskaImport
    })
    if (imported) console.log(`Imported from Viska: ${imported.terms} glossary terms`)
  } catch (err) {
    console.error('Importing from Viska failed', err)
  }

  // Dictation left on last time starts again with referat. A locally built
  // engine (REFERAT_DICTATION_ENGINE) starts it regardless, for development.
  const dictation = getSettings().dictation
  if (dictation.enabled || process.env.REFERAT_DICTATION_ENGINE) {
    applyDictationSettings({ ...dictation, enabled: true }).catch((error) =>
      console.error('Dikteringen startade inte:', error)
    )
  }

  // A new version of referat can ship rebuilt components; the installed ones
  // follow along. Shortly after launch, so it never delays the start. Only
  // a packaged app has a release of its own to compare with.
  if (app.isPackaged || process.env.REFERAT_COMPONENT_BASE_URL) {
    setTimeout(() => {
      updateLocalAiComponents(
        (component) => component.startsWith('dictation-') && isDictationRunning()
      )
        .then(async (updated) => {
          if (updated.some((component) => component.startsWith('dictation-'))) {
            await restartDictationAfterUpdate()
          }
          // Meetings and dictation share one speech component now; an older
          // transcription component is replaced by it.
          await migrateSpeechComponents()
        })
        .catch((error) => console.error('Komponenterna kunde inte uppdateras', error))
    }, 15_000)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  disposeLab()
  closeQuestionSession()
  stopAllLocalAiComponents()
  shutdownDictation()
  isQuitting = true
})

// Quit when all windows are closed (Windows/Linux). A hidden-to-tray window is
// not "closed", so an active recording keeps the app alive.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
