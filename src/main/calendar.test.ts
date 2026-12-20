import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, CalendarFetch } from '../shared/types'
import { calendarRows, eventKey, isRecorded, todayMeetings } from '../shared/calendar'

const { read, send } = vi.hoisted(() => ({
  read: vi.fn<(launch: boolean) => Promise<CalendarFetch>>(),
  send: vi.fn()
}))
let folder: string
vi.mock('electron', () => ({
  app: { getPath: () => folder },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send } }] }
}))
vi.mock('./outlookCalendar', () => ({ readOutlookCalendar: read }))
vi.mock('./projects', () => ({ listProjects: () => [], createProject: () => ({ id: 'p' }) }))

const morning = new Date(2026, 9, 26, 9)
function occurrence(day: number): CalendarEvent {
  const start = new Date(2026, 9, day, 9, 10).toISOString()
  return {
    key: eventKey('series', start),
    seriesId: 'series',
    subject: 'Styrgrupp',
    start,
    end: new Date(2026, 9, day, 10).toISOString(),
    recurring: true,
    location: '',
    teamsUrl: ''
  }
}
const today = occurrence(26)
const tomorrow = occurrence(27)
const week: CalendarFetch = { status: 'ok', events: [today, tomorrow] }
let calendar: typeof import('./calendar')

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'referat-calendar-'))
  vi.resetModules()
  vi.useFakeTimers()
  vi.setSystemTime(morning)
  send.mockReset()
  read.mockReset().mockResolvedValue(week)
  calendar = await import('./calendar')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  rmSync(folder, { recursive: true, force: true })
})

describe('shared calendar', () => {
  it('shares passive reads even with no selections and refreshes on demand and at local midnight', async () => {
    expect(calendar.getCalendarSnapshot()).toBeNull()
    await Promise.all([
      calendar.refreshCalendar('background'),
      calendar.refreshCalendar('background')
    ])
    await calendar.refreshCalendar('background')
    expect(read.mock.calls).toEqual([[false]])
    vi.setSystemTime(new Date(2026, 9, 26, 9, 10))
    await calendar.refreshCalendar('background')
    vi.setSystemTime(new Date(2026, 9, 26, 23, 59))
    await calendar.refreshCalendar('manual')
    vi.setSystemTime(new Date(2026, 9, 27, 0, 0))
    await calendar.refreshCalendar('background')
    expect(read.mock.calls).toEqual([[false], [false], [true], [false]])
    expect(send).toHaveBeenCalledTimes(4)
  })

  it('persists single exceptions and shows the same next meeting in every view', async () => {
    await calendar.refreshCalendar('background')
    calendar.setCalendarSeriesRecorded('series', true)
    calendar.setCalendarMeetingRecorded(today, false)
    const snapshot = calendar.getCalendarSnapshot()!
    const { remaining } = todayMeetings(snapshot.events, morning)
    expect(remaining).toEqual([today])
    expect(isRecorded(remaining[0], snapshot.selection)).toBe(false)
    expect(calendarRows(snapshot.events, snapshot.selection, +morning).recorded[0]).toMatchObject({
      event: tomorrow,
      skipped: [today.key]
    })
    expect(calendar.getNextCalendarRecording()).toEqual(tomorrow)
    calendar.setCalendarMeetingRecorded(today, true)
    expect(calendar.getNextCalendarRecording()).toEqual(today)
    expect(read).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(4)
  })

  it('does not restore canceled meetings when a passive read finishes after a manual refresh', async () => {
    const slow = Promise.withResolvers<CalendarFetch>()
    read.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ status: 'ok', events: [] })
    const background = calendar.refreshCalendar('background')
    await calendar.refreshCalendar('manual')
    slow.resolve(week)
    await background
    expect(read.mock.calls).toEqual([[false], [true]])
    expect(calendar.getCalendarSnapshot()?.events).toEqual([])
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('distinguishes unavailable, stale and successfully emptied calendars', async () => {
    read.mockResolvedValueOnce({ status: 'unavailable' })
    await calendar.refreshCalendar('background')
    expect(calendar.getCalendarSnapshot()).toMatchObject({
      events: [],
      problem: { status: 'unavailable' }
    })
    await calendar.refreshCalendar('manual')
    calendar.setCalendarMeetingRecorded(today, true)
    read.mockRejectedValueOnce(new Error('Outlook busy'))
    await calendar.refreshCalendar('manual')
    expect(calendar.getCalendarSnapshot()).toMatchObject({
      events: week.events,
      problem: { status: 'error' }
    })
    expect(calendar.getNextCalendarRecording()).toEqual(today)
    read.mockResolvedValueOnce({ status: 'ok', events: [] })
    await calendar.refreshCalendar('manual')
    expect(calendar.getCalendarSnapshot()).toMatchObject({ events: [], problem: null })
    expect(calendar.getNextCalendarRecording()).toBeNull()
  })

  it('only considers one overlapping meeting after a slow read across several ticks', async () => {
    const alsoToday = { ...today, seriesId: 'other', key: eventKey('other', today.start) }
    vi.setSystemTime(new Date(2026, 9, 26, 9, 10))
    calendar.setCalendarMeetingRecorded(today, true)
    calendar.setCalendarMeetingRecorded(alsoToday, true)
    const onDue = vi.fn()
    vi.stubGlobal('process', { ...process, platform: 'win32' })
    const stop = calendar.watchCalendar({
      recording: () => false,
      activeRecordingIds: () => [],
      onDue,
      onRemind: vi.fn(),
      onEnd: vi.fn()
    })
    const slow = Promise.withResolvers<CalendarFetch>()
    read.mockReturnValueOnce(slow.promise)
    await vi.advanceTimersByTimeAsync(45_000)
    slow.resolve({ status: 'ok', events: [today, alsoToday] })
    await vi.advanceTimersByTimeAsync(1)
    expect(onDue).toHaveBeenCalledTimes(1)
    stop()
  })

  it('waits for the periodic read before starting a meeting canceled at its scheduled time', async () => {
    await calendar.refreshCalendar('manual')
    calendar.setCalendarSeriesRecorded('series', true)
    const onDue = vi.fn()
    vi.stubGlobal('process', { ...process, platform: 'win32' })
    const stop = calendar.watchCalendar({
      recording: () => false,
      activeRecordingIds: () => [],
      onDue,
      onRemind: vi.fn(),
      onEnd: vi.fn()
    })
    const slow = Promise.withResolvers<CalendarFetch>()
    read.mockReturnValueOnce(slow.promise)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(read.mock.calls).toEqual([[true], [false]])
    expect(onDue).not.toHaveBeenCalled()
    slow.resolve({ status: 'ok', events: [tomorrow] })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(calendar.getNextCalendarRecording()).toEqual(tomorrow)
    expect(onDue).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(3)
    stop()
  })
})
