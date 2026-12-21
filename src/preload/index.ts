import { contextBridge, ipcRenderer } from 'electron'
import type {
  RendererApi,
  PipelineProgressEvent,
  QuestionProgressEvent,
  UpdateDownloadedEvent,
  LocalAiComponentStatus,
  CallEvent,
  CalendarRecordingEnd,
  CalendarRecordingEvent,
  DictationEntry
} from '../shared/types'
import { IPC, type InvokeName } from '../main/ipc'

/** The RendererApi method that sends its arguments to the main-process handler. */
function invoke<K extends InvokeName>(name: K): RendererApi[K] {
  return ((...args: unknown[]) => ipcRenderer.invoke(IPC[name], ...args)) as RendererApi[K]
}

/** Subscribe to a main -> renderer event; the result unsubscribes. */
function listen<T>(channel: string): (cb: (e: T) => void) => () => void {
  return (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, data: T): void => cb(data)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

const api: RendererApi = {
  // Meetings
  beginImport: invoke('beginImport'),
  writeImportSegment: invoke('writeImportSegment'),
  finishImport: invoke('finishImport'),
  cancelImport: invoke('cancelImport'),
  listMeetings: invoke('listMeetings'),
  getMeeting: invoke('getMeeting'),
  deleteMeeting: invoke('deleteMeeting'),
  searchMeetings: invoke('searchMeetings'),
  renameMeeting: invoke('renameMeeting'),
  retryPipeline: invoke('retryPipeline'),
  resummarize: invoke('resummarize'),
  openMinutes: invoke('openMinutes'),
  saveMinutes: invoke('saveMinutes'),
  rewriteMinutes: invoke('rewriteMinutes'),
  previewProtocol: invoke('previewProtocol'),
  generateSummary: invoke('generateSummary'),
  deleteSummary: invoke('deleteSummary'),
  listQuestions: invoke('listQuestions'),
  askQuestion: invoke('askQuestion'),
  saveAnswerAsSummary: invoke('saveAnswerAsSummary'),
  extractActionItems: invoke('extractActionItems'),
  updateActionItems: invoke('updateActionItems'),
  exportActionItems: invoke('exportActionItems'),

  // Speakers
  renameSpeaker: invoke('renameSpeaker'),
  dismissSpeakerSuggestion: invoke('dismissSpeakerSuggestion'),
  listSpeakerProfiles: invoke('listSpeakerProfiles'),
  deleteSpeakerProfile: invoke('deleteSpeakerProfile'),
  deleteAllSpeakerProfiles: invoke('deleteAllSpeakerProfiles'),

  // Glossary
  listGlossaryTerms: invoke('listGlossaryTerms'),
  addGlossaryEntry: invoke('addGlossaryEntry'),
  updateGlossaryTerm: invoke('updateGlossaryTerm'),
  deleteGlossaryTerm: invoke('deleteGlossaryTerm'),
  applyGlossary: invoke('applyGlossary'),

  // Projects
  listProjects: invoke('listProjects'),
  createProject: invoke('createProject'),
  updateProject: invoke('updateProject'),
  deleteProject: invoke('deleteProject'),
  setMeetingProject: invoke('setMeetingProject'),
  listProjectSummaries: invoke('listProjectSummaries'),
  generateProjectSummary: invoke('generateProjectSummary'),
  deleteProjectSummary: invoke('deleteProjectSummary'),
  copyProjectSummary: invoke('copyProjectSummary'),

  // Recording
  addRecordingNote: invoke('addRecordingNote'),
  listRecordingNotes: invoke('listRecordingNotes'),
  setNoteExcerpt: invoke('setNoteExcerpt'),
  deleteRecordingNote: invoke('deleteRecordingNote'),
  startRecording: invoke('startRecording'),
  appendAudioChunk: invoke('appendAudioChunk'),
  saveLevelEnvelope: invoke('saveLevelEnvelope'),
  finishRecording: invoke('finishRecording'),
  cancelRecording: invoke('cancelRecording'),
  transcribeLive: invoke('transcribeLive'),

  // Settings
  getSettings: invoke('getSettings'),
  saveTranscriptionSettings: invoke('saveTranscriptionSettings'),
  saveSummarySettings: invoke('saveSummarySettings'),
  saveDiarizationSettings: invoke('saveDiarizationSettings'),
  saveGeneralSettings: invoke('saveGeneralSettings'),
  saveDictationSettings: invoke('saveDictationSettings'),
  listDictationMicrophones: invoke('listDictationMicrophones'),
  getDictationMicrophone: invoke('getDictationMicrophone'),
  listDictations: invoke('listDictations'),
  deleteDictation: invoke('deleteDictation'),
  clearDictations: invoke('clearDictations'),
  testTranscriptionConnection: invoke('testTranscriptionConnection'),
  testSummaryConnection: invoke('testSummaryConnection'),
  updateCodex: invoke('updateCodex'),
  installClaudeRuntime: invoke('installClaudeRuntime'),
  openClaudeLogin: invoke('openClaudeLogin'),
  detectAgents: invoke('detectAgents'),
  testDiarizationConnection: invoke('testDiarizationConnection'),
  listLocalAiComponents: invoke('listLocalAiComponents'),
  installLocalAiComponent: invoke('installLocalAiComponent'),
  removeLocalAiComponent: invoke('removeLocalAiComponent'),

  // Export
  exportProtocol: invoke('exportProtocol'),
  copyProtocol: invoke('copyProtocol'),
  openFollowUpEmail: invoke('openFollowUpEmail'),

  // Events
  onPipelineProgress: listen<PipelineProgressEvent>(IPC.pipelineProgress),
  onQuestionProgress: listen<QuestionProgressEvent>(IPC.questionProgress),
  onUpdateDownloaded: listen<UpdateDownloadedEvent>(IPC.updateDownloaded),
  onLocalAiComponentProgress: listen<LocalAiComponentStatus>(IPC.localAiComponentProgress),
  onCallDetected: listen<CallEvent>(IPC.callDetected),
  onDictationAdded: listen<DictationEntry>(IPC.dictationAdded),
  onOpenDictationSettings: listen<void>(IPC.openDictationSettings),
  onCalendarRecordingDue: listen<CalendarRecordingEvent>(IPC.calendarRecordingDue),
  onCalendarChanged: listen<void>(IPC.calendarChanged),
  onCalendarRecordingEnd: listen<CalendarRecordingEnd>(IPC.calendarRecordingEnd),

  // Calendar
  refreshCalendar: invoke('refreshCalendar'),
  getCalendarSnapshot: invoke('getCalendarSnapshot'),
  setCalendarDefaults: invoke('setCalendarDefaults'),
  getAgendaPreview: invoke('getAgendaPreview'),
  getInvitation: invoke('getInvitation'),
  removeInvitation: invoke('removeInvitation'),
  setCalendarMeetingRecorded: invoke('setCalendarMeetingRecorded'),
  setCalendarSeriesRecorded: invoke('setCalendarSeriesRecorded'),
  getNextCalendarRecording: invoke('getNextCalendarRecording'),
  confirmCalendarCall: invoke('confirmCalendarCall'),
  keepCalendarRecording: invoke('keepCalendarRecording'),

  // Updates
  installUpdateNow: invoke('installUpdateNow'),

  // Misc
  openExternal: invoke('openExternal'),
  setTitleBarTheme: invoke('setTitleBarTheme'),
  getAppVersion: invoke('getAppVersion')
}

// Under sandbox:true a preload can only require('electron') + polyfilled node
// builtins — it must NOT require external npm modules, or the whole preload
// fails to load and window.api never appears. The window always runs with
// contextIsolation, so the bridge is the only way in.
try {
  contextBridge.exposeInMainWorld('api', api)
} catch (error) {
  console.error(error)
}
