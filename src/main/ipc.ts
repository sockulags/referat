// Central registry of IPC channel names (kebab-case) to avoid typos.
// Both the handler registration (main) and the preload bridge import these.

import type { RendererApi } from '../shared/types'

export const IPC = {
  // Meetings
  beginImport: 'import:begin',
  writeImportSegment: 'import:segment',
  finishImport: 'import:finish',
  cancelImport: 'import:cancel',
  listMeetings: 'meetings:list',
  getMeeting: 'meetings:get',
  deleteMeeting: 'meetings:delete',
  searchMeetings: 'meetings:search',
  renameMeeting: 'meetings:rename',
  retryPipeline: 'pipeline:retry',
  resummarize: 'pipeline:resummarize',
  openMinutes: 'minutes:open',
  saveMinutes: 'minutes:save',
  rewriteMinutes: 'minutes:rewrite',
  previewProtocol: 'export:preview',
  generateSummary: 'summaries:generate',
  deleteSummary: 'summaries:delete',
  listQuestions: 'questions:list',
  askQuestion: 'questions:ask',
  saveAnswerAsSummary: 'questions:save-as-summary',
  extractActionItems: 'meetings:extract-action-items',
  updateActionItems: 'meetings:update-action-items',
  exportActionItems: 'meetings:export-action-items',

  // Speakers
  renameSpeaker: 'speakers:rename',
  dismissSpeakerSuggestion: 'speakers:dismiss-suggestion',
  listSpeakerProfiles: 'speakers:list-profiles',
  deleteSpeakerProfile: 'speakers:delete-profile',
  deleteAllSpeakerProfiles: 'speakers:delete-all-profiles',

  // Glossary
  listGlossaryTerms: 'glossary:list',
  addGlossaryEntry: 'glossary:add',
  updateGlossaryTerm: 'glossary:update',
  deleteGlossaryTerm: 'glossary:delete',
  applyGlossary: 'glossary:apply',

  // Projects
  listProjects: 'projects:list',
  createProject: 'projects:create',
  updateProject: 'projects:update',
  deleteProject: 'projects:delete',
  setMeetingProject: 'projects:set-meeting',
  listProjectSummaries: 'projects:list-summaries',
  generateProjectSummary: 'projects:generate-summary',
  deleteProjectSummary: 'projects:delete-summary',
  copyProjectSummary: 'projects:copy-summary',

  // Recording
  addRecordingNote: 'recording:add-note',
  listRecordingNotes: 'recording:list-notes',
  setNoteExcerpt: 'recording:note-excerpt',
  deleteRecordingNote: 'recording:delete-note',
  startRecording: 'recording:start',
  appendAudioChunk: 'recording:append-chunk',
  finishRecording: 'recording:finish',
  cancelRecording: 'recording:cancel',
  saveLevelEnvelope: 'recording:levels',
  transcribeLive: 'recording:transcribe-live',

  // Settings
  getSettings: 'settings:get',
  saveTranscriptionSettings: 'settings:save-transcription',
  saveSummarySettings: 'settings:save-summary',
  saveDiarizationSettings: 'settings:save-diarization',
  saveGeneralSettings: 'settings:save-general',
  saveDictationSettings: 'settings:save-dictation',
  listDictationMicrophones: 'dictation:list-microphones',
  getDictationMicrophone: 'dictation:current-microphone',
  listDictations: 'dictation:list',
  deleteDictation: 'dictation:delete',
  clearDictations: 'dictation:clear',
  testTranscriptionConnection: 'settings:test-transcription',
  testSummaryConnection: 'settings:test-summary',
  updateCodex: 'settings:update-codex',
  installClaudeRuntime: 'settings:install-claude',
  openClaudeLogin: 'settings:claude-login',
  detectAgents: 'settings:detect-agents',
  testDiarizationConnection: 'settings:test-diarization',
  listLocalAiComponents: 'local-ai:list',
  installLocalAiComponent: 'local-ai:install',
  removeLocalAiComponent: 'local-ai:remove',

  // Export
  exportProtocol: 'export:protocol',
  copyProtocol: 'export:copy',
  openFollowUpEmail: 'export:follow-up-email',

  // Calendar
  refreshCalendar: 'calendar:refresh',
  getCalendarSnapshot: 'calendar:snapshot',
  setCalendarDefaults: 'calendar:set-defaults',
  getAgendaPreview: 'meetings:agenda-preview',
  getInvitation: 'meetings:get-invitation',
  removeInvitation: 'meetings:remove-invitation',
  setCalendarMeetingRecorded: 'calendar:set-meeting',
  setCalendarSeriesRecorded: 'calendar:set-series',
  getNextCalendarRecording: 'calendar:next',
  confirmCalendarCall: 'calendar:confirm-call',
  keepCalendarRecording: 'calendar:keep-recording',

  // Updates
  installUpdateNow: 'updater:install-now',

  // Misc
  openExternal: 'misc:open-external',
  setTitleBarTheme: 'misc:title-bar-theme',
  getAppVersion: 'misc:app-version',

  // Events (main -> renderer)
  pipelineProgress: 'pipeline:progress',
  questionProgress: 'questions:progress',
  updateDownloaded: 'updater:downloaded',
  localAiComponentProgress: 'local-ai:progress',
  callDetected: 'calls:detected',
  dictationAdded: 'dictation:added',
  openDictationSettings: 'dictation:open-settings',
  calendarRecordingDue: 'calendar:recording-due',
  calendarChanged: 'calendar:changed',
  calendarRecordingEnd: 'calendar:recording-end'
} as const

/** RendererApi methods that are requests to main, as opposed to event subscriptions. */
export type InvokeName = Exclude<
  keyof RendererApi,
  | 'onPipelineProgress'
  | 'onQuestionProgress'
  | 'onUpdateDownloaded'
  | 'onLocalAiComponentProgress'
  | 'onCallDetected'
  | 'onDictationAdded'
  | 'onOpenDictationSettings'
  | 'onCalendarRecordingDue'
  | 'onCalendarChanged'
  | 'onCalendarRecordingEnd'
>
