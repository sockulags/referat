// Which calendar meetings referat records by itself, and when. Pure, so main
// (which starts the recordings) and the calendar view agree on every tick.

import type {
  CalendarDefaults,
  CalendarEvent,
  CalendarSelection,
  CalendarTiming,
  Project
} from './types'

/** How long after a ticked meeting's start referat still starts recording it. */
export const START_GRACE_MS = 10 * 60 * 1000

/** How long referat waits for an answer to "stop the recording?" before it stops by itself. */
export const END_STOP_GRACE_MS = 5 * 60 * 1000

/** How long before a recorded meeting starts referat reminds about it. */
export const REMINDER_LEAD_MS = 60 * 1000

/** Ticks older than this are forgotten, so the file does not grow forever. */
const KEEP_PAST_MS = 2 * 24 * 60 * 60 * 1000

export const EMPTY_SELECTION: CalendarSelection = {
  occurrences: [],
  series: [],
  skipped: [],
  seriesProjects: {}
}

/** An occurrence is a series at a start time; a moved meeting gets a new key. */
export function eventKey(seriesId: string, start: string): string {
  return `${seriesId}|${start}`
}

export const DEFAULT_CALENDAR_FIELDS: CalendarDefaults = {
  title: true,
  participants: false,
  agenda: false
}

/** A saved occurrence is a complete exception, including its privacy choices.
 * Changing the series must never opt that occurrence into collecting more. */
export function calendarDefaults(
  event: CalendarEvent,
  selection: CalendarSelection,
  series = false
): CalendarDefaults {
  if (!series && selection.occurrenceDefaults?.[event.key])
    return selection.occurrenceDefaults[event.key]
  if (event.recurring && selection.seriesDefaults?.[event.seriesId])
    return selection.seriesDefaults[event.seriesId]
  return DEFAULT_CALENDAR_FIELDS
}

export function withCalendarDefaults(
  selection: CalendarSelection,
  event: CalendarEvent,
  scope: 'series' | 'occurrence',
  defaults: CalendarDefaults | null
): CalendarSelection {
  const prop = scope === 'series' ? 'seriesDefaults' : 'occurrenceDefaults'
  const id = scope === 'series' ? event.seriesId : event.key
  const rules = { ...selection[prop] }
  if (defaults) rules[id] = defaults
  else delete rules[id]
  return { ...selection, [prop]: rules }
}

function seriesOfKey(key: string): string {
  return key.slice(0, key.lastIndexOf('|'))
}

function startOfKey(key: string): number {
  return Date.parse(key.slice(key.lastIndexOf('|') + 1))
}

export function isRecorded(event: CalendarEvent, selection: CalendarSelection): boolean {
  if (selection.skipped.includes(event.key)) return false
  if (event.recurring && selection.series.includes(event.seriesId)) return true
  return selection.occurrences.includes(event.key)
}

/** Only explicit meeting links identify a supported desktop client. A room
 * name or a browser using the microphone says nothing about the actual call. */
export function calendarCallApp(event: CalendarEvent): 'teams' | 'zoom' | null {
  const link = event.teamsUrl || event.location.trim()
  if (/^https:\/\/teams\.microsoft\.com\/(l\/meetup-join|meet)\/[^\s/?#]+/i.test(link))
    return 'teams'
  if (/^https:\/\/(?:[a-z0-9-]+\.)*zoom\.us\/(?:j|wc\/join)\/\d+(?:[/?#]|$)/i.test(link))
    return 'zoom'
  return null
}

export function calendarTiming(
  event: CalendarEvent,
  selection: CalendarSelection,
  series = false
): CalendarTiming {
  const override = selection.occurrenceTiming?.[event.key]
  if (!series && override) return override
  return event.recurring && selection.callSeries?.includes(event.seriesId) ? 'call' : 'clock'
}

/** Tick or untick one meeting. Unticking one meeting of a ticked series skips just that one. */
export function withMeetingRecorded(
  selection: CalendarSelection,
  event: CalendarEvent,
  recorded: boolean,
  timing?: CalendarTiming
): CalendarSelection {
  const inSeries = event.recurring && selection.series.includes(event.seriesId)
  const occurrences = selection.occurrences.filter((k) => k !== event.key)
  const skipped = selection.skipped.filter((k) => k !== event.key)
  if (recorded && !inSeries) occurrences.push(event.key)
  if (!recorded && inSeries) skipped.push(event.key)
  const occurrenceTiming = { ...selection.occurrenceTiming }
  if (recorded && timing) occurrenceTiming[event.key] = timing
  if (!recorded && !inSeries) delete occurrenceTiming[event.key]
  return { ...selection, occurrences, skipped, occurrenceTiming }
}

/**
 * Tick or untick a whole series. Either way the meetings ticked or skipped one
 * by one before are forgotten: the series' tick is what counts from now on.
 * The series keeps its project, so ticking it again records into the same one.
 */
export function withSeriesRecorded(
  selection: CalendarSelection,
  seriesId: string,
  recorded: boolean,
  timing?: CalendarTiming
): CalendarSelection {
  const callSeries = (selection.callSeries ?? []).filter((id) => id !== seriesId)
  if (recorded && timing === 'call') callSeries.push(seriesId)
  // Changing the timing of an existing series preserves skips and overrides.
  if (recorded && selection.series.includes(seriesId) && timing) return { ...selection, callSeries }
  const other = (k: string): boolean => seriesOfKey(k) !== seriesId
  const series = selection.series.filter((id) => id !== seriesId)
  if (recorded) series.push(seriesId)
  return {
    ...selection,
    series,
    callSeries,
    occurrenceTiming: Object.fromEntries(
      Object.entries(selection.occurrenceTiming ?? {}).filter(([key]) => other(key))
    ),
    occurrences: selection.occurrences.filter(other),
    skipped: selection.skipped.filter(other)
  }
}

/** Drops ticks of meetings that are long over. Series ticks stay. */
export function pruneSelection(selection: CalendarSelection, now: number): CalendarSelection {
  const recent = (k: string): boolean => !(startOfKey(k) < now - KEEP_PAST_MS)
  return {
    ...selection,
    occurrenceDefaults: Object.fromEntries(
      Object.entries(selection.occurrenceDefaults ?? {}).filter(([key]) => recent(key))
    ),
    occurrenceTiming: Object.fromEntries(
      Object.entries(selection.occurrenceTiming ?? {}).filter(([key]) => recent(key))
    ),
    occurrences: selection.occurrences.filter(recent),
    skipped: selection.skipped.filter(recent)
  }
}

/**
 * The ticked meeting to start recording now, if any: one that has started,
 * at most START_GRACE_MS ago and is not over, and was not already started
 * (`handled`). The earliest wins when two overlap.
 */
export function dueEvent(
  events: CalendarEvent[],
  selection: CalendarSelection,
  now: number,
  handled: ReadonlySet<string>
): CalendarEvent | undefined {
  return events
    .filter((e) => {
      const start = Date.parse(e.start)
      const end = Date.parse(e.end)
      return (
        isRecorded(e, selection) &&
        calendarTiming(e, selection) === 'clock' &&
        !handled.has(e.key) &&
        start <= now &&
        now < Math.min(end, start + START_GRACE_MS)
      )
    })
    .sort((a, b) => a.start.localeCompare(b.start))[0]
}

/**
 * The recording referat will start next: the soonest recorded meeting that
 * has not started, or started so recently that it would still be recorded.
 */
export function nextRecording(
  events: CalendarEvent[],
  selection: CalendarSelection,
  now: number
): CalendarEvent | undefined {
  return events
    .filter(
      (e) =>
        isRecorded(e, selection) &&
        Date.parse(e.end) > now &&
        (calendarTiming(e, selection) === 'call' || Date.parse(e.start) + START_GRACE_MS > now)
    )
    .sort((a, b) => a.start.localeCompare(b.start))[0]
}

/**
 * The recorded meetings to remind about now: starting within REMINDER_LEAD_MS
 * and not reminded before (`reminded` holds their keys).
 */
export function remindersDue(
  events: CalendarEvent[],
  selection: CalendarSelection,
  now: number,
  reminded: ReadonlySet<string>
): CalendarEvent[] {
  return events.filter((e) => {
    const start = Date.parse(e.start)
    return (
      isRecorded(e, selection) &&
      calendarTiming(e, selection) === 'clock' &&
      !reminded.has(e.key) &&
      start - REMINDER_LEAD_MS <= now &&
      now < start
    )
  })
}

/**
 * What to do with a recording the calendar started, once its meeting is over:
 * nothing before the end, then ask, then stop when nobody answered within
 * END_STOP_GRACE_MS of asking. `askedAt` is when it asked, null before; once
 * the user chose to keep recording (`kept`), nothing more.
 */
export function endOfMeetingStep(
  end: number,
  now: number,
  state: { askedAt: number | null; kept: boolean }
): 'wait' | 'ask' | 'stop' {
  if (state.kept || now < end) return 'wait'
  if (state.askedAt === null) return 'ask'
  return now >= state.askedAt + END_STOP_GRACE_MS ? 'stop' : 'wait'
}

/** The local calendar day of an ISO time, "YYYY-MM-DD". */
export function localDay(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Today's individual occurrences. Use local midnights so meetings spanning
 * midnight and days with daylight saving changes work like Outlook's query. */
export function todayMeetings(
  events: CalendarEvent[],
  now: Date
): { earlier: CalendarEvent[]; remaining: CalendarEvent[] } {
  const midnight = new Date(now)
  midnight.setHours(0, 0, 0, 0)
  const tomorrow = new Date(midnight)
  tomorrow.setDate(midnight.getDate() + 1)
  const today = events
    .filter(
      (e) => Date.parse(e.start) < tomorrow.getTime() && Date.parse(e.end) > midnight.getTime()
    )
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  return {
    earlier: today.filter((e) => Date.parse(e.end) <= now.getTime()),
    remaining: today.filter((e) => Date.parse(e.end) > now.getTime())
  }
}

/**
 * One row of the calendar view: a single meeting, or a recurring series shown
 * by its next occurrence (for a recorded series, the next one not skipped).
 */
export interface CalendarRow {
  kind: 'single' | 'series'
  event: CalendarEvent
  recorded: boolean
  /** Occurrences of a recorded series the user skipped, still ahead. */
  skipped: string[]
}

/**
 * The view's two lists, soonest first: what referat will record, and the
 * other meetings. Meetings that are over are left out. A recurring series is
 * one row, and a recorded one stays among the recorded even with every
 * occurrence in view skipped. An occurrence ticked on its own (outside a recorded series) gets a
 * row of its own among the recorded ones.
 */
export function calendarRows(
  events: CalendarEvent[],
  selection: CalendarSelection,
  now: number
): { recorded: CalendarRow[]; other: CalendarRow[] } {
  const ahead = events
    .filter((e) => Date.parse(e.end) > now)
    .sort((a, b) => a.start.localeCompare(b.start))
  const rows: CalendarRow[] = []
  const series = new Map<string, CalendarEvent[]>()
  for (const e of ahead) {
    if (!e.recurring) {
      rows.push({ kind: 'single', event: e, recorded: isRecorded(e, selection), skipped: [] })
    } else {
      series.set(e.seriesId, [...(series.get(e.seriesId) ?? []), e])
    }
  }
  for (const [id, list] of series) {
    if (selection.series.includes(id)) {
      const skipped = list.filter((e) => selection.skipped.includes(e.key)).map((e) => e.key)
      const next = list.find((e) => !skipped.includes(e.key))
      rows.push({ kind: 'series', event: next ?? list[0], recorded: true, skipped })
      continue
    }
    for (const e of list.filter((o) => selection.occurrences.includes(o.key))) {
      rows.push({ kind: 'single', event: e, recorded: true, skipped: [] })
    }
    // Avoid presenting an individually scheduled occurrence as the next
    // unrecorded meeting when there is another one in the same series.
    const next = list.find((e) => !isRecorded(e, selection))
    rows.push({ kind: 'series', event: next ?? list[0], recorded: false, skipped: [] })
  }
  rows.sort((a, b) => a.event.start.localeCompare(b.event.start))
  return { recorded: rows.filter((r) => r.recorded), other: rows.filter((r) => !r.recorded) }
}

/**
 * Where a recurring series' recordings go: the project referat made for it
 * when it still exists, else a project with the series' name, else a new one.
 */
export function seriesProject(
  projects: Project[],
  rememberedId: string | undefined,
  subject: string
): { id: string } | { create: string } {
  if (rememberedId && projects.some((p) => p.id === rememberedId)) return { id: rememberedId }
  const name = subject.trim()
  const named = projects.find((p) => p.name.trim().toLowerCase() === name.toLowerCase())
  return named ? { id: named.id } : { create: name }
}

/** One preview and recording policy. Never redirect a deleted explicit choice
 * to a namesake, which might supply unintended context to the summary. */
export function calendarProject(
  projects: Project[],
  event: CalendarEvent,
  selection: CalendarSelection,
  defaults: CalendarDefaults
): { id: string } | { create: string } {
  const existing = (id?: string): string => projects.find((p) => p.id === id)?.id ?? ''
  if (defaults.projectId !== undefined) return { id: existing(defaults.projectId) }
  if (!event.recurring) return { id: '' }
  const remembered = selection.seriesProjects[event.seriesId]
  if (!defaults.title || !event.subject.trim()) return { id: existing(remembered) }
  return seriesProject(projects, remembered, event.subject)
}
