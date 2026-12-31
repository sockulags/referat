import { tinyLab } from './tinyLab'
// Registers every IPC handler in the RendererApi contract.

import { ipcMain, app, clipboard, BrowserWindow, dialog } from 'electron'
import type { QuestionProgressEvent, RendererApi } from '../shared/types'
import {
  feedMeeting,
  finishLiveMeeting,
  startLiveMeeting,
  applyDictationSettings,
  applySpeechModel,
  dictationMicrophone,
  listDictationMicrophones,
  syncDictationGlossary
} from './dictationService'
import { IPC, type InvokeName } from './ipc'
import { importDestinations, importRoutes } from '../shared/mediaImport'
import { validStarts } from '../shared/recordingTime'
import {
  beginImport,
  writeImportSegment,
  finishImport,
  cancelImport,
  routesHash
} from './mediaImport'
import * as storage from './storage'
import * as settings from './settings'
import * as glossary from './glossary'
import * as dictationHistory from './dictationHistory'
import * as projects from './projects'
import * as projectSummary from './projectSummary'
import {
  applyGlossaryToMeeting,
  generateProjectOverview,
  enqueue,
  generateSummary,
  retryPipeline,
  resummarize
} from './pipeline'
import {
  addRecordingNote,
  listRecordingNotes,
  setNoteExcerpt,
  deleteRecordingNote
} from './recordingNotes'
import { openMinutes, saveMinutes, rewriteMinutes } from './minutes'
import {
  previewProtocol,
  exportProtocol,
  copyProtocol,
  exportActionItems,
  openFollowUpEmail
} from './export'
import { extractActionItems, saveActionItems } from './actionItems'
import { askQuestion, closeQuestionSession, saveAnswerAsSummary } from './questions'
import { classifyError } from './providers/shared'
import { searchMeetings } from './search'
import { applyOpenAtLogin } from './background'
import { testTranscriptionConnection, transcribeLiveWindow } from './providers/transcription'
import { testSummaryConnection } from './providers/summary'
import { listCodexModels } from './providers/codexStatus'
import { listClaudeModels } from './providers/claude'
import { hasCodexLogin, openCodexLogin } from './providers/codex'
import { hasClaudeLogin, openClaudeLogin } from './providers/claude'
import { installClaudeRuntime, isClaudeRuntimeInstalled } from './claudeRuntime'
import { openExternalSafe } from './security'
import * as calendar from './calendar'
import { captureInvitation, getInvitation, getAgendaPreview, removeInvitation } from './invitations'
import { applyNativeTheme, setTitleBarTheme } from './titleBar'
import {
  installLocalAiComponent,
  listLocalAiComponents,
  removeLocalAiComponent
} from './localAiComponents'

type Handler<K extends InvokeName> = (
  ...args: Parameters<RendererApi[K]>
) => ReturnType<RendererApi[K]> | Awaited<ReturnType<RendererApi[K]>>

/**
 * Register the handler for one RendererApi method. Its arguments and result
 * are checked against the contract the preload exposes. Handlers pass on
 * the arguments they name, so a stray extra argument from the renderer never
 * reaches a function with more optional parameters than the contract.
 */
function handle<K extends InvokeName>(name: K, fn: Handler<K>): void {
  ipcMain.handle(IPC[name], (_e, ...args) => fn(...(args as Parameters<RendererApi[K]>)))
}

/**
 * A glossary change reaches a running dictation engine too, so a word fixed
 * from the Diktat page is right in the very next dictation.
 */
function withDictationGlossary<T>(result: T): T {
  syncDictationGlossary().catch((error) =>
    console.error('Kunde inte skicka ordlistan till dikteringen', error)
  )
  return result
}

function sendQuestionProgress(event: QuestionProgressEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.questionProgress, event)
  }
}

/** Called after app is ready. Registers all handlers exactly once. */
export function registerIpcHandlers(): void {
  handle('tinyLab', tinyLab)
  // ---- Meetings ----
  handle('beginImport', (options) => beginImport(options))
  handle('writeImportSegment', (id, start, data) => writeImportSegment(id, start, data))
  handle('cancelImport', (id) => cancelImport(id))
  handle('finishImport', (id, duration) => {
    finishImport(id, duration)
    enqueue(id)
  })
  handle('listMeetings', () => storage.listMeetings())
  handle('getMeeting', (id) => storage.getMeeting(id))
  handle('deleteMeeting', (id) => {
    closeQuestionSession(id)
    storage.deleteMeeting(id)
  })
  handle('searchMeetings', (query, filter) => searchMeetings(query, filter))
  handle('renameMeeting', (id, title) => storage.renameMeeting(id, title))
  handle('retryPipeline', async (id) => {
    const approved = storage.readMeta(id)?.imported?.routesHash
    if (approved && approved !== routesHash()) {
      const current = settings.getSettings()
      const { response } = await dialog.showMessageBox({
        type: 'question',
        message: 'Inställningarna har ändrats. Använd de här tjänsterna för importen?',
        detail: importDestinations(current)
          .map((row) => row.join(' → '))
          .join('\n'),
        buttons: ['Avbryt', 'Fortsätt'],
        defaultId: 0,
        cancelId: 0
      })
      if (response !== 1 || storage.readMeta(id)?.status !== 'error') return
      storage.updateMeta(id, { imported: { routesHash: routesHash(importRoutes(current)) } })
    }
    retryPipeline(id)
  })
  handle('retranscribe', (id) => {
    if (storage.readMeta(id)?.status === 'done' && storage.audioSegmentPaths(id).length) {
      closeQuestionSession(id)
      enqueue(id, 'full')
    }
  })
  handle('resummarize', (id) => resummarize(id))
  handle('openMinutes', (id, sid) => openMinutes(id, sid))
  handle('saveMinutes', (id, sid, edit) => saveMinutes(id, sid, edit))
  handle('rewriteMinutes', (id, sid, request) => rewriteMinutes(id, sid, request))
  handle('previewProtocol', (id, sid) => previewProtocol(id, sid))
  handle('generateSummary', (meetingId, templateId, focus, agendaApproval) =>
    generateSummary(meetingId, templateId, focus, agendaApproval)
  )
  handle('deleteSummary', (meetingId, summaryId) => storage.deleteSummary(meetingId, summaryId))
  handle('listQuestions', (meetingId) => storage.readQuestions(meetingId))
  handle('askQuestion', async (meetingId, question) => {
    try {
      const asked = await askQuestion(meetingId, question, (text) =>
        sendQuestionProgress({ meetingId, text })
      )
      return { ok: true, question: asked }
    } catch (err) {
      return { ok: false, ...classifyError(err) }
    }
  })
  handle('saveAnswerAsSummary', (meetingId, questionId) =>
    saveAnswerAsSummary(meetingId, questionId)
  )
  handle('extractActionItems', (meetingId) => extractActionItems(meetingId))
  handle('updateActionItems', (meetingId, items) => saveActionItems(meetingId, items))
  handle('exportActionItems', (meetingId, format) => exportActionItems(meetingId, format))

  // ---- Speakers ----
  handle('renameSpeaker', (meetingId, speakerId, name) =>
    storage.renameSpeaker(meetingId, speakerId, name)
  )

  // ---- Glossary ----
  handle('listGlossaryTerms', () => glossary.listGlossaryTerms())
  handle('addGlossaryEntry', (canonical, variant, projectId) =>
    withDictationGlossary(glossary.addGlossaryEntry(canonical, variant, projectId))
  )
  handle('updateGlossaryTerm', (id, patch) =>
    withDictationGlossary(glossary.updateGlossaryTerm(id, patch))
  )
  handle('deleteGlossaryTerm', (id) => withDictationGlossary(glossary.deleteGlossaryTerm(id)))
  handle('applyGlossary', (meetingId) => applyGlossaryToMeeting(meetingId))

  // ---- Projects ----
  handle('listProjects', () => projects.listProjects())
  handle('createProject', (name) => projects.createProject(name))
  handle('updateProject', (id, patch) => projects.updateProject(id, patch))
  handle('deleteProject', (id) => {
    // Meetings first: if this is interrupted, the project still exists and
    // the user can delete it again; the other way round would leave meetings
    // pointing at a project that is gone.
    storage.clearProject(id)
    glossary.deleteProjectTerms(id)
    projectSummary.deleteProjectSummaries(id)
    projects.deleteProject(id)
  })
  handle('setMeetingProject', (meetingId, projectId) => {
    if (projectId && !projects.getProject(projectId)) throw new Error('Projektet finns inte')
    storage.setMeetingProject(meetingId, projectId)
  })
  handle('listProjectSummaries', (projectId) => projectSummary.listProjectSummaries(projectId))
  handle('generateProjectSummary', (projectId, focus) => generateProjectOverview(projectId, focus))
  handle('deleteProjectSummary', (projectId, summaryId) =>
    projectSummary.deleteProjectSummary(projectId, summaryId)
  )
  handle('copyProjectSummary', (projectId, summaryId) => {
    const summary = projectSummary.listProjectSummaries(projectId).find((s) => s.id === summaryId)
    clipboard.writeText(summary?.markdown ?? '')
  })

  // ---- Recording ----
  handle('feedMeeting', feedMeeting)
  handle('startRecording', (title, templateId, projectId, requestId) => {
    if (
      requestId &&
      (storage.isRecordingActive() ||
        !calendar.validCalendarStart(requestId, settings.getSettings().detectCalls))
    )
      return null
    const project = projects.getProject(projectId)
    // Outside a project the chosen template becomes the preselection for
    // the next recording. A project keeps its own default instead, so one
    // odd meeting does not change what the next one starts with.
    if (!requestId && templateId && !project) settings.setDefaultSummaryTemplate(templateId)
    const meta = storage.createMeeting(title, templateId, project?.id)
    if (requestId) calendar.bindCalendarRecording(requestId, meta.id)
    const config = settings.getTranscriptionConfig()
    if (config.preset === 'built-in' && config.live && ['sv', 'en'].includes(config.language)) {
      return {
        meetingId: meta.id,
        streamPcm: startLiveMeeting(meta.id, config.language, storage.appendLiveSegment)
      }
    }
    return { meetingId: meta.id }
  })
  handle('appendAudioChunk', async (meetingId, chunk, segmentIndex) => {
    await storage.appendAudioChunk(meetingId, chunk, segmentIndex)
    const invitation = calendar.takeCalendarInvitation(meetingId)
    if (invitation && storage.activeRecordingIds().includes(meetingId))
      captureInvitation(meetingId, invitation.event, invitation.defaults)
  })
  handle('addRecordingNote', (id, atSec, text) => addRecordingNote(id, atSec, text))
  handle('listRecordingNotes', (id) => listRecordingNotes(id))
  handle('setNoteExcerpt', (id, noteId, segmentId, revision) =>
    setNoteExcerpt(id, noteId, segmentId, revision)
  )
  handle('deleteRecordingNote', (id, noteId) => deleteRecordingNote(id, noteId))
  handle('finishRecording', async (meetingId, durationSec, starts, live) => {
    if (live === 'interrupted') {
      void finishLiveMeeting(meetingId)
      return storage.finishRecording(meetingId, durationSec, starts, 'interrupted')
    }
    try {
      await storage.finishRecording(meetingId, durationSec, starts)
    } catch (error) {
      void finishLiveMeeting(meetingId)
      throw error
    }
    const transcript = await finishLiveMeeting(meetingId, live?.frames)
    // The live stream keeps running while a file rotates. Its transcript and
    // the player must therefore share the file starts measured on that stream.
    if (
      transcript &&
      live &&
      validStarts(live.segmentStartsSec, storage.audioSegmentPaths(meetingId).length)
    ) {
      transcript.segmentStartsSec = live.segmentStartsSec
      storage.updateMeta(meetingId, { recordingStartsSec: live.segmentStartsSec })
    }
    enqueue(meetingId, 'full', undefined, transcript)
  })
  handle('saveLevelEnvelope', (meetingId, envelope) =>
    storage.writeLevelEnvelope(meetingId, envelope)
  )
  handle('cancelRecording', async (meetingId) => {
    void finishLiveMeeting(meetingId)
    await storage.cancelRecording(meetingId)
  })
  handle('transcribeLive', async (audio, meetingId) => {
    const config = settings.getTranscriptionConfig()
    // Checked here, not only in the renderer: this is what decides whether
    // audio leaves the computer while the meeting is still going on.
    if (!config.live) throw new Error('Live-transkribering är avstängd')
    const text = await transcribeLiveWindow(audio, config)
    const { transcript } = glossary.applyGlossary(
      { language: config.language, segments: [], text },
      glossary.termsForProject(meetingId ? storage.readMeta(meetingId)?.projectId : undefined)
    )
    return transcript.text
  })

  // ---- Settings ----
  handle('getSettings', () => settings.getSettings())
  handle('saveTranscriptionSettings', (s) => settings.saveTranscriptionSettings(s))
  handle('saveSummarySettings', (s) => settings.saveSummarySettings(s))
  handle('saveGeneralSettings', async (s) => {
    settings.saveGeneralSettings(s)
    if (s.openAtLogin !== undefined) applyOpenAtLogin(s.openAtLogin)
    if (s.theme !== undefined) applyNativeTheme()
    if (s.speechModel !== undefined || s.dictationBackend !== undefined) await applySpeechModel()
  })
  handle('saveDictationSettings', async (s) => {
    settings.saveDictationSettings(s)
    await applyDictationSettings(settings.getSettings().dictation)
  })
  handle('listDictationMicrophones', () => listDictationMicrophones())
  handle('getDictationMicrophone', () => dictationMicrophone())
  handle('listDictations', () => dictationHistory.listDictations())
  handle('deleteDictation', (id) => dictationHistory.deleteDictation(id))
  handle('clearDictations', () => dictationHistory.clearDictations())
  handle('testTranscriptionConnection', () =>
    testTranscriptionConnection(settings.getTranscriptionConfig())
  )
  handle('testSummaryConnection', async () => {
    const main = settings.getSummaryConfig()
    const correction = settings.getSummaryConfig('correction')
    const result = await testSummaryConnection(main)
    if (
      !result.ok ||
      main.backend === 'http' ||
      (main.model === correction.model && main.effort === correction.effort)
    )
      return result
    const second = await testSummaryConnection(correction)
    return second.ok ? result : { ...second, message: `Renskrivning: ${second.message}` }
  })
  handle('listAgentModels', (agent) => (agent === 'codex' ? listCodexModels() : listClaudeModels()))
  handle('openCodexLogin', () => openCodexLogin())
  handle('installClaudeRuntime', () => installClaudeRuntime())
  handle('openClaudeLogin', () => openClaudeLogin())
  handle('detectAgents', () => ({
    codex: hasCodexLogin(),
    // Only a Claude that can answer right away is offered first; otherwise a
    // user who skips the test would meet the missing program at the first meeting.
    claude: hasClaudeLogin() && isClaudeRuntimeInstalled()
  }))
  handle('listLocalAiComponents', () => listLocalAiComponents())
  handle('installLocalAiComponent', (component) => installLocalAiComponent(component))
  handle('removeLocalAiComponent', (component) => removeLocalAiComponent(component))

  // ---- Export ----
  handle('exportProtocol', (id, format, summaryId, approved) =>
    exportProtocol(id, format, summaryId, approved)
  )
  handle('copyProtocol', (id, summaryId, approved) => copyProtocol(id, summaryId, approved))
  handle('openFollowUpEmail', (meetingId, summaryId) => openFollowUpEmail(meetingId, summaryId))

  // ---- Calendar ----
  handle('refreshCalendar', (mode) => calendar.refreshCalendar(mode))
  handle('getAgendaPreview', (id, route) => getAgendaPreview(id, route))
  handle('getInvitation', (id) => getInvitation(id))
  handle('removeInvitation', (id) => removeInvitation(id))
  handle('setCalendarDefaults', (key, scope, defaults) =>
    calendar.setCalendarDefaults(key, scope, defaults)
  )
  handle('getCalendarSnapshot', () => calendar.getCalendarSnapshot())
  handle('setCalendarMeetingRecorded', (event, recorded, timing) =>
    calendar.setCalendarMeetingRecorded(event, recorded, timing)
  )
  handle('setCalendarSeriesRecorded', (seriesId, recorded, timing) =>
    calendar.setCalendarSeriesRecorded(seriesId, recorded, timing)
  )
  handle('getNextCalendarRecording', () => calendar.getNextCalendarRecording())
  handle('confirmCalendarCall', (id, key) =>
    settings.getSettings().detectCalls && !storage.isRecordingActive()
      ? calendar.confirmCalendarCall(id, key)
      : null
  )
  handle('keepCalendarRecording', (id) => calendar.keepCalendarRecording(id))

  // ---- Misc ----
  handle('openExternal', (url) => openExternalSafe(url))
  handle('setTitleBarTheme', (dark) => setTitleBarTheme(dark))
  handle('getAppVersion', () => app.getVersion())
}
