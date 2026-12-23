// The calendar's ticks and the timer that acts on them. Which meetings the
// user ticked lives in userData/calendar.json. While anything is ticked,
// referat rereads Outlook now and then and, when a ticked meeting starts,
// asks the window to record it. Call timing instead waits for confirmation
// of one specific microphone session. Both use the meeting title and, for
// recurring series, that series' project.

import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { CalendarCalls, FollowedCall, callCandidate, type CallSignal } from './calendarCalls'
import { app, BrowserWindow } from 'electron'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type {
  CalendarCallOffer,
  NextCalendarRecording,
  CalendarTiming,
  CalendarDefaults,
  CalendarEvent,
  CalendarFetch,
  CalendarSnapshot,
  CalendarRecordingEnd,
  CalendarRecordingEvent,
  CalendarSelection
} from '../shared/types'
import {
  EMPTY_SELECTION,
  END_STOP_GRACE_MS,
  calendarTiming,
  calendarDefaults,
  withCalendarDefaults,
  isRecorded,
  dueEvent,
  endOfMeetingStep,
  remindersDue,
  nextRecording,
  localDay,
  pruneSelection,
  calendarProject,
  withMeetingRecorded,
  withSeriesRecorded
} from '../shared/calendar'
import { writeJsonAtomic } from './jsonFile'
import { createProject, listProjects } from './projects'
import { readOutlookCalendar } from './outlookCalendar'
import { IPC } from './ipc'

const TICK_MS = 15_000
const REFRESH_MS = 10 * 60_000
const UNTITLED = 'Möte från kalendern'
/** How long a calendar recording may take to start before referat stops waiting for it. */
const START_WAIT_MS = 60_000

function selectionPath(): string {
  return join(app.getPath('userData'), 'calendar.json')
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []

function parseDefaults(value: unknown): CalendarDefaults | null {
  if (!value || typeof value !== 'object') return null
  const rule = value as Partial<CalendarDefaults>
  if (
    typeof rule.title !== 'boolean' ||
    typeof rule.participants !== 'boolean' ||
    typeof rule.agenda !== 'boolean'
  )
    return null
  const approved =
    rule.agenda && typeof rule.agendaRoute === 'string' && /^[a-f0-9]{64}$/.test(rule.agendaRoute)
  return {
    title: rule.title,
    participants: rule.participants,
    agenda: rule.agenda,
    ...(approved ? { agendaRoute: rule.agendaRoute } : {}),
    ...(typeof rule.projectId === 'string' ? { projectId: rule.projectId } : {}),
    ...(typeof rule.templateId === 'string' && rule.templateId
      ? { templateId: rule.templateId }
      : {})
  }
}

function readRules(value: unknown): Record<string, CalendarDefaults> {
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, raw]) => {
      const rule = parseDefaults(raw)
      return rule ? [[key, rule]] : []
    })
  )
}

/** The saved ticks; a missing or broken file is no ticks at all. */
export function getCalendarSelection(): CalendarSelection {
  try {
    if (!existsSync(selectionPath())) return EMPTY_SELECTION
    const raw = JSON.parse(readFileSync(selectionPath(), 'utf-8')) as Record<string, unknown>
    const projects =
      raw.seriesProjects && typeof raw.seriesProjects === 'object' ? raw.seriesProjects : {}
    return {
      occurrences: strings(raw.occurrences),
      occurrenceDefaults: readRules(raw.occurrenceDefaults),
      seriesDefaults: readRules(raw.seriesDefaults),
      series: strings(raw.series),
      callSeries: strings(raw.callSeries),
      occurrenceTiming: Object.fromEntries(
        Object.entries(
          raw.occurrenceTiming && typeof raw.occurrenceTiming === 'object'
            ? raw.occurrenceTiming
            : {}
        ).filter((e): e is [string, CalendarTiming] => e[1] === 'clock' || e[1] === 'call')
      ),
      skipped: strings(raw.skipped),
      seriesProjects: Object.fromEntries(
        Object.entries(projects).filter((e): e is [string, string] => typeof e[1] === 'string')
      )
    }
  } catch (err) {
    console.error('Could not read calendar.json, treating it as empty', err)
    return EMPTY_SELECTION
  }
}

/** Tells every window the calendar changed, so the menu's next recording follows. */
function announceChange(): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.calendarChanged)
}

function saveSelection(selection: CalendarSelection): CalendarSelection {
  const pruned = pruneSelection(selection, Date.now())
  writeJsonAtomic(selectionPath(), pruned)
  announceChange()
  return pruned
}

export function setCalendarMeetingRecorded(
  event: CalendarEvent,
  recorded: boolean,
  timing?: CalendarTiming
): CalendarSelection {
  return saveSelection(withMeetingRecorded(getCalendarSelection(), event, recorded, timing))
}

export function setCalendarSeriesRecorded(
  seriesId: string,
  recorded: boolean,
  timing?: CalendarTiming
): CalendarSelection {
  return saveSelection(withSeriesRecorded(getCalendarSelection(), seriesId, recorded, timing))
}

/** The renderer chooses the scope, but main derives the series from the
 * current event and accepts only the fields we support. */
export function setCalendarDefaults(
  key: string,
  scope: 'series' | 'occurrence',
  value: CalendarDefaults | null
): void {
  const event = known.find((e) => e.key === key)
  const rule = parseDefaults(value)
  if (
    !event ||
    !(scope === 'occurrence' || (scope === 'series' && event.recurring)) ||
    (value !== null && !rule)
  )
    throw new Error('Invalid calendar selection')
  const before = getCalendarSelection()
  const after = withCalendarDefaults(before, event, scope, rule)
  const unhide = known.some(
    (e) => !calendarDefaults(e, before).title && calendarDefaults(e, after).title
  )
  saveSelection(after)
  known = visibleEvents(known, after)
  if (latest?.status === 'ok') latest = { status: 'ok', events: known }
  if (unhide) {
    // Replace a pending read made with the old title policy.
    pending = undefined
    lastRead = 0
    void refreshCalendar('background')
  }
}

function visibleEvents(events: CalendarEvent[], selection: CalendarSelection): CalendarEvent[] {
  return events.map((e) => (calendarDefaults(e, selection).title ? e : { ...e, subject: '' }))
}

/** The last meetings read from Outlook; the timer works from these between reads. */
let known: CalendarEvent[] = []

let latest: CalendarFetch | null = null
let lastRead = 0
let pending: { manual: boolean; done: Promise<void> } | undefined

export function getCalendarSnapshot(): CalendarSnapshot | null {
  if (!latest) return null
  const selection = getCalendarSelection()
  return {
    events: known,
    offer: callOffer(selection),
    selection,
    problem: latest.status === 'ok' ? null : latest
  }
}

/**
 * Home, Calendar and the scheduler share one refresh interval. A manual read
 * may launch Outlook and supersede a passive one. A late reply must never
 * restore canceled events. An unsuccessful read keeps the last known schedule.
 */
export function refreshCalendar(mode: 'manual' | 'background'): Promise<void> {
  const manual = mode === 'manual'
  if (pending && (!manual || pending.manual)) return pending.done
  const now = new Date()
  if (
    !manual &&
    latest &&
    now.getTime() >= lastRead &&
    now.getTime() - lastRead < REFRESH_MS &&
    localDay(now.toISOString()) === localDay(new Date(lastRead).toISOString())
  ) {
    return Promise.resolve()
  }

  const done = readOutlookCalendar(manual, getCalendarSelection())
    .catch((error): CalendarFetch => ({ status: 'error', message: String(error) }))
    .then((result) => {
      if (pending?.done !== done) return
      pending = undefined
      lastRead = now.getTime()
      // A user may opt out while a COM query is still running.
      if (result.status === 'ok') {
        known = visibleEvents(result.events, getCalendarSelection())
        latest = { status: 'ok', events: known }
      } else latest = result
      announceChange()
    })
  pending = { manual, done }
  return done
}

export function getNextCalendarRecording(): NextCalendarRecording | null {
  const selection = getCalendarSelection()
  const offer = callOffer(selection)
  const waiting = offer && known.find((e) => e.key === offer.eventKey)
  if (waiting) return { ...waiting, timing: 'call', offerId: offer.id }
  const event = nextRecording(
    known.filter((e) => !handled.has(e.key) && e.key !== session?.event.key),
    selection,
    Date.now()
  )
  return event ? { ...event, timing: calendarTiming(event, selection) } : null
}

interface CalendarSession {
  defaults: CalendarDefaults
  event: CalendarEvent
  request: CalendarRecordingEvent
  dueAt: number
  meetingId?: string
  askedAt: number | null
  kept: boolean
  call?: FollowedCall
  invitationRequested?: boolean
  callEnded?: boolean
}

let session: CalendarSession | null = null
const handled = new Set<string>()
const calls = new CalendarCalls()
let offered: { identity: string; id: string } | undefined

function callOffer(selection: CalendarSelection): CalendarCallOffer | null {
  const now = Date.now()
  const signal = calls.active(now)
  if (!signal || signal.app === 'browser' || latest?.status !== 'ok') return null
  const event = callCandidate(known, selection, signal, now)
  if (!event || handled.has(event.key) || session) return null
  const identity = JSON.stringify([
    signal,
    event.key,
    event.subject,
    event.teamsUrl,
    event.location
  ])
  if (offered?.identity !== identity) offered = { identity, id: randomUUID() }
  return {
    id: offered.id,
    eventKey: event.key,
    start: event.start,
    title: event.subject || UNTITLED,
    app: signal.app
  }
}

/** Process microphone observations in main only. A call can suggest a meeting,
 * never trigger recording without an explicit confirmation of that occurrence. */
export function observeCalendarCalls(
  signals: CallSignal[] | null,
  active: string[],
  onEnd: (e: CalendarRecordingEnd) => void
): CalendarCallOffer | null {
  const now = Date.now()
  let changed = false
  if (session?.meetingId && !active.includes(session.meetingId)) {
    session = null
    changed = true
  }
  if (session?.call && !session.kept && session.meetingId) {
    const result = session.call.update(signals)
    if (result === 'stop') {
      session.kept = true
      session.callEnded = true
      onEnd({ state: 'stop', meetingId: session.meetingId, callEnded: true })
    } else if (result === 'uncertain') {
      session.askedAt = now
      onEnd({ state: 'uncertain', meetingId: session.meetingId, title: session.request.title })
    }
  }
  // A replacement may be offered after the previous recording has closed.
  // Never reuse a signal that overlapped the original call.
  const recording = active.some((id) => !session?.callEnded || id !== session.meetingId)
  if (!calls.observe(signals, recording, now) && !changed) return null
  announceChange()
  return calls.active(now) ? callOffer(getCalendarSelection()) : null
}

function prepareRecording(event: CalendarEvent, call?: FollowedCall): CalendarRecordingEvent {
  const selection = getCalendarSelection()
  const defaults = calendarDefaults(event, selection)
  const title = (defaults.title && event.subject) || UNTITLED
  const request: CalendarRecordingEvent = {
    templateId: defaults.templateId,
    requestId: randomUUID(),
    timing: call ? 'call' : 'clock',
    title,
    projectId: projectFor(event, selection, defaults)
  }
  // A failed attempt at confirming a call may be retried after the request
  // expires. The timer, on the other hand, must never retry automatically.
  if (!call) handled.add(event.key)
  session = { defaults, event, request, dueAt: Date.now(), askedAt: null, kept: false, call }
  return request
}

export function confirmCalendarCall(offerId: string, key: string): CalendarRecordingEvent | null {
  const offer = callOffer(getCalendarSelection())
  const signal = calls.active(Date.now())
  const event = known.find((e) => e.key === key)
  if (pending || !offer || offer.id !== offerId || offer.eventKey !== key || !event || !signal)
    return null
  const request = prepareRecording(event, new FollowedCall(signal))
  announceChange()
  return request
}

/** The window resolves the template asynchronously. Check the selection and
 * the microphone session again before allowing it to open the recorder. */
export function validCalendarStart(requestId: string, detectCalls: boolean): boolean {
  if (!session || session.request.requestId !== requestId || session.meetingId) return false
  const now = Date.now()
  const event = known.find((e) => e.key === session?.event.key)
  const selection = getCalendarSelection()
  if (
    !event ||
    now - session.dueAt > START_WAIT_MS ||
    event.subject !== session.event.subject ||
    !isDeepStrictEqual(calendarDefaults(event, selection), session.defaults) ||
    !isRecorded(event, selection) ||
    calendarTiming(event, selection) !== session.request.timing ||
    Date.parse(event.end) <= now
  )
    return false
  if (!session.call) return true
  const signal = calls.active(now)
  return (
    detectCalls &&
    !pending &&
    event.teamsUrl === session.event.teamsUrl &&
    event.location === session.event.location &&
    latest?.status === 'ok' &&
    !!signal &&
    signal.app === session.call.signal.app &&
    signal.startedAt === session.call.signal.startedAt &&
    callCandidate(known, selection, signal, now)?.key === event.key
  )
}

/** Never infer ownership from the next recording that happens to appear. */
export function bindCalendarRecording(requestId: string, meetingId: string): void {
  if (!session || session.request.requestId !== requestId || session.meetingId) return
  session.meetingId = meetingId
  handled.add(session.event.key)
}

/** Wait for the first successful audio write. A denied microphone should
 * never trigger a request for protected Outlook data. */
export function takeCalendarInvitation(
  meetingId: string
): { event: CalendarEvent; defaults: CalendarDefaults } | undefined {
  if (!session || session.meetingId !== meetingId || session.invitationRequested) return
  session.invitationRequested = true
  const current = calendarDefaults(session.event, getCalendarSelection())
  const defaults = {
    ...session.defaults,
    participants: session.defaults.participants && current.participants,
    agenda: session.defaults.agenda && current.agenda
  }
  if (!defaults.agenda || defaults.agendaRoute !== current.agendaRoute) delete defaults.agendaRoute
  if (!defaults.participants && !defaults.agenda) return
  return { event: session.event, defaults }
}

export function keepCalendarRecording(meetingId: string): void {
  if (session && session.meetingId === meetingId) session.kept = true
}

function hasTicks(selection: CalendarSelection): boolean {
  return selection.occurrences.length > 0 || selection.series.length > 0
}

/** The project a recurring series records into, made at its first recording. */
function projectFor(
  event: CalendarEvent,
  selection: CalendarSelection,
  defaults: CalendarDefaults
): string {
  const target = calendarProject(listProjects(), event, selection, defaults)
  const id = 'id' in target ? target.id : createProject(target.create).id
  if (
    id &&
    event.recurring &&
    defaults.projectId === undefined &&
    selection.seriesProjects[event.seriesId] !== id
  ) {
    saveSelection({
      ...selection,
      seriesProjects: { ...selection.seriesProjects, [event.seriesId]: id }
    })
  }
  return id
}

/**
 * Starts the timer. `onDue` gets a ticked meeting once, when it starts and no
 * other recording is going on. Outlook is reread in the background only while
 * something is ticked, and never started for it.
 */
export function watchCalendar(opts: {
  testing?: boolean
  recording: () => boolean
  activeRecordingIds: () => string[]
  onDue: (e: CalendarRecordingEvent) => void
  onRemind: (event: CalendarEvent) => void
  onEnd: (e: CalendarRecordingEnd) => void
}): () => void {
  if (process.platform !== 'win32' && !opts.testing) return () => {}
  const reminded = new Set<string>()
  let stopped = false
  let checking = false

  /** Ties the session to the recording the window started, and acts when its meeting is over. */
  const follow = (now: number): void => {
    if (!session) return
    const active = opts.activeRecordingIds()
    if (!session.meetingId) {
      if (now - session.dueAt > START_WAIT_MS) {
        session = null
        announceChange()
      }
      return
    }
    const meetingId = session.meetingId
    if (!active.includes(meetingId)) {
      session = null
      announceChange()
      return
    }
    const title = session.request.title
    if (session.call) {
      // The clock never stops a confirmed call, even on overtime.
      if (!session.kept && session.askedAt === null && now >= Date.parse(session.event.end)) {
        session.askedAt = now
        opts.onEnd({ state: 'overtime', title, meetingId })
      }
      return
    }
    const step = endOfMeetingStep(Date.parse(session.event.end), now, session)
    if (step === 'ask') {
      session.askedAt = now
      opts.onEnd({
        state: 'ask',
        title,
        meetingId,
        stopAt: new Date(now + END_STOP_GRACE_MS).toISOString()
      })
    } else if (step === 'stop') {
      // Asked once, stopped once: a stop the window could not carry out is not repeated.
      session.kept = true
      opts.onEnd({ state: 'stop', meetingId })
    }
  }

  const tick = async (): Promise<void> => {
    follow(Date.now())
    if (checking || !hasTicks(getCalendarSelection())) return
    // A refresh may remove a meeting or the user may untick it during the read.
    // A slow Outlook must not resume multiple scheduler ticks at once.
    checking = true
    try {
      await refreshCalendar('background')
    } finally {
      checking = false
    }
    if (stopped || pending) return
    const now = Date.now()
    const selection = getCalendarSelection()
    for (const event of remindersDue(known, selection, now, reminded)) {
      reminded.add(event.key)
      opts.onRemind(event)
    }
    if (session || opts.recording()) return
    const event = dueEvent(known, selection, now, handled)
    if (!event) return
    try {
      opts.onDue(prepareRecording(event))
    } catch (err) {
      console.error('Could not start the calendar recording', err)
    }
  }

  const timer = setInterval(() => void tick(), TICK_MS)
  return () => {
    stopped = true
    clearInterval(timer)
  }
}
