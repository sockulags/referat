import { useEffect } from 'react'
import { resolveStartTemplateId } from '../../shared/projects'
import type { CalendarRecordingEvent } from '../../shared/types'
import { useApp } from './store'

/** Confirmed calls and clock starts use the same project, template, recording
 * controls and consent reminder. Main validates the request again on start. */
export async function beginCalendarRecording(e: CalendarRecordingEvent): Promise<void> {
  const { view, settings, setPendingTitle, setPendingStart, setCall, navigate } = useApp.getState()
  if (view === 'recording' || view === 'onboarding' || !settings) return
  const projects = await window.api.listProjects()
  const project = projects.find((p) => p.id === e.projectId)
  const templateId = resolveStartTemplateId(settings.summary.templates, {
    picked: e.templateId,
    project,
    lastUsed: settings.summary.defaultTemplateId
  })
  if (useApp.getState().view === 'recording') return
  setPendingTitle(e.title)
  setPendingStart({
    templateId,
    projectId: project?.id ?? '',
    calendarRequestId: e.requestId,
    timing: e.timing
  })
  setCall(undefined)
  navigate('recording')
}

export function useCalendarRecordings(): void {
  useEffect(
    () => window.api.onCalendarRecordingDue((event) => void beginCalendarRecording(event)),
    []
  )
}
