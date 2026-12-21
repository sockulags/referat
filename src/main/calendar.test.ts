import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { CallSignal } from './calendarCalls'
import type {
  CalendarEvent,
  CalendarFetch,
  CalendarCallOffer,
  CalendarRecordingEvent
} from '../shared/types'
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
    expect(read.mock.calls.map(([launch]) => [launch])).toEqual([[false]])
    vi.setSystemTime(new Date(2026, 9, 26, 9, 10))
    await calendar.refreshCalendar('background')
    vi.setSystemTime(new Date(2026, 9, 26, 23, 59))
    await calendar.refreshCalendar('manual')
    vi.setSystemTime(new Date(2026, 9, 27, 0, 0))
    await calendar.refreshCalendar('background')
    expect(read.mock.calls.map(([launch]) => [launch])).toEqual([[false], [false], [true], [false]])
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
    expect(calendar.getNextCalendarRecording()).toMatchObject(tomorrow)
    calendar.setCalendarMeetingRecorded(today, true)
    expect(calendar.getNextCalendarRecording()).toMatchObject(today)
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
    expect(read.mock.calls.map(([launch]) => [launch])).toEqual([[false], [true]])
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
    expect(calendar.getNextCalendarRecording()).toMatchObject(today)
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
    const stop = calendar.watchCalendar({
      testing: true,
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
    const stop = calendar.watchCalendar({
      testing: true,
      recording: () => false,
      activeRecordingIds: () => [],
      onDue,
      onRemind: vi.fn(),
      onEnd: vi.fn()
    })
    const slow = Promise.withResolvers<CalendarFetch>()
    read.mockReturnValueOnce(slow.promise)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(read.mock.calls.map(([launch]) => [launch])).toEqual([[true], [false]])
    expect(onDue).not.toHaveBeenCalled()
    slow.resolve({ status: 'ok', events: [tomorrow] })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(calendar.getNextCalendarRecording()).toMatchObject(tomorrow)
    expect(onDue).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(3)
    stop()
  })
})

describe('calendar recording timing', () => {
  const online = { ...today, teamsUrl: 'https://teams.microsoft.com/l/meetup-join/test' }
  const offer = (): CalendarCallOffer | null => calendar.getCalendarSnapshot()!.offer
  const signal = (): CallSignal => ({ app: 'teams', startedAt: Date.now() })
  const setup = async (
    events = [online]
  ): Promise<{
    active: string[]
    onDue: Mock
    onRemind: Mock
    onEnd: Mock
    sample: (signals: CallSignal[] | null) => void
    confirm: (mic: CallSignal) => CalendarRecordingEvent
    start: (mic: CallSignal, id?: string) => void
    stop: () => void
  }> => {
    read.mockResolvedValue({ status: 'ok', events })
    await calendar.refreshCalendar('manual')
    calendar.setCalendarSeriesRecorded('series', true, 'call')
    const active: string[] = []
    const onDue = vi.fn()
    const onEnd = vi.fn()
    const onRemind = vi.fn()
    const stop = calendar.watchCalendar({
      testing: true,
      recording: () => active.length > 0,
      activeRecordingIds: () => active,
      onDue,
      onRemind,
      onEnd
    })
    const sample = (signals: CallSignal[] | null): void => {
      calendar.observeCalendarCalls(signals, active, onEnd)
    }
    const confirm = (mic: CallSignal): CalendarRecordingEvent => {
      sample([mic])
      expect(offer()).toBeNull()
      sample([mic])
      const { id, eventKey } = offer()!
      const request = calendar.confirmCalendarCall(id, eventKey)!
      expect(request).toMatchObject({ title: online.subject, timing: 'call', projectId: 'p' })
      expect(calendar.confirmCalendarCall(id, eventKey)).toBeNull()
      expect(calendar.validCalendarStart(request.requestId, true)).toBe(true)
      return request
    }
    const start = (mic: CallSignal, id = 'recording'): void => {
      const request = confirm(mic)
      active.push(id)
      calendar.bindCalendarRecording(request.requestId, id)
      expect(calendar.validCalendarStart(request.requestId, true)).toBe(false)
    }
    return { stop, sample, onEnd, active, start, confirm, onRemind, onDue }
  }

  it('never falls back to the clock when a selected call does not happen', async () => {
    const { stop, onDue, onRemind } = await setup()
    await vi.advanceTimersByTimeAsync(35 * 60_000)
    expect(calendar.getNextCalendarRecording()).toMatchObject({ timing: 'call' })
    await vi.advanceTimersByTimeAsync(26 * 60_000)
    expect(calendar.getNextCalendarRecording()).toBeNull()
    expect(onDue).not.toHaveBeenCalled()
    expect(onRemind).not.toHaveBeenCalled()
    stop()
  })

  it('offers an early call and stops early only after two consecutive absences', async () => {
    const { start, onEnd, sample, stop } = await setup()
    const mic = signal()
    start(mic)
    calendar.keepCalendarRecording('different')
    sample([])
    sample([mic])
    sample([])
    expect(onEnd).not.toHaveBeenCalled()
    sample([])
    sample([])
    expect(onEnd.mock.calls).toEqual([[{ state: 'stop', meetingId: 'recording', callEnded: true }]])
    stop()
  })

  it('accepts a late call, warns once on overtime and stays on until the call ends', async () => {
    const { start, onEnd, sample, stop, onDue } = await setup()
    await vi.advanceTimersByTimeAsync(35 * 60_000)
    start(signal())
    await vi.advanceTimersByTimeAsync(32 * 60_000)
    expect(onDue).not.toHaveBeenCalled()
    expect(onEnd.mock.calls).toEqual([
      [{ state: 'overtime', title: online.subject, meetingId: 'recording' }]
    ])
    sample([])
    sample([])
    expect(onEnd).toHaveBeenLastCalledWith({
      state: 'stop',
      meetingId: 'recording',
      callEnded: true
    })
    stop()
  })

  it('reports an unreadable registry and respects manual takeover', async () => {
    const { start, onEnd, sample, stop } = await setup()
    start(signal())
    sample([])
    sample(null)
    sample(null)
    sample(null)
    expect(onEnd).toHaveBeenCalledWith({
      state: 'uncertain',
      title: online.subject,
      meetingId: 'recording'
    })
    calendar.keepCalendarRecording('recording')
    sample([])
    sample([])
    await vi.advanceTimersByTimeAsync(70 * 60_000)
    expect(onEnd).toHaveBeenCalledTimes(1)
    stop()
  })

  it('requires a new confirmation when one Teams session directly replaces another', async () => {
    const second = {
      ...online,
      key: eventKey('series', online.end),
      start: online.end,
      end: tomorrow.start
    }
    const { start, onEnd, sample, active, stop } = await setup([online, second])
    vi.setSystemTime(new Date(online.start))
    start(signal())
    vi.setSystemTime(new Date(second.start))
    const next = signal()
    sample([next])
    expect(onEnd).toHaveBeenCalledWith({ state: 'stop', meetingId: 'recording', callEnded: true })
    expect(offer()).toBeNull()
    active.pop()
    sample([next])
    expect(offer()?.eventKey).toBe(second.key)
    expect(calendar.getNextCalendarRecording()?.offerId).toBe(offer()!.id)
    expect(calendar.confirmCalendarCall(offer()!.id, second.key)?.timing).toBe('call')
    stop()
  })

  it('rejects competing invitations, stale confirmations, calendar errors and cancellations', async () => {
    const { sample, stop } = await setup()
    const mic = signal()
    sample([mic])
    sample([mic])
    const old = offer()!
    read.mockResolvedValueOnce({
      status: 'ok',
      events: [online, { ...online, subject: 'Annan', key: 'other' }]
    })
    await calendar.refreshCalendar('manual')
    expect(offer()).toBeNull()
    read.mockResolvedValueOnce({ status: 'unavailable' })
    await calendar.refreshCalendar('manual')
    expect(offer()).toBeNull()
    read.mockResolvedValueOnce({ status: 'ok', events: [{ ...online, subject: 'Flyttat' }] })
    await calendar.refreshCalendar('manual')
    expect(calendar.confirmCalendarCall(old.id, old.eventKey)).toBeNull()
    const request = calendar.confirmCalendarCall(offer()!.id, online.key)!
    read.mockResolvedValueOnce({ status: 'ok', events: [] })
    await calendar.refreshCalendar('manual')
    expect(calendar.validCalendarStart(request.requestId, true)).toBe(false)
    stop()
  })

  it('rechecks the live session while the renderer resolves the template', async () => {
    const { confirm, sample, stop } = await setup()
    const request = confirm(signal())
    expect(calendar.validCalendarStart(request.requestId, false)).toBe(false)
    sample([])
    expect(calendar.validCalendarStart(request.requestId, true)).toBe(false)
    stop()
  })

  it('allows a new confirmation after an expired request but never reuses a recorded occurrence', async () => {
    const { confirm, start, active, sample, stop } = await setup()
    const old = confirm(signal())
    await vi.advanceTimersByTimeAsync(75000)
    expect(calendar.validCalendarStart(old.requestId, true)).toBe(false)
    start(signal())
    active.pop()
    const next = { ...signal(), startedAt: Date.now() - 1 }
    sample([next])
    sample([next])
    expect(offer()).toBeNull()
    stop()
  })

  it('keeps scheduled starts for in-person meetings and cannot stop a later manual recording', async () => {
    const { onDue, onRemind, active, onEnd, stop } = await setup([today])
    calendar.setCalendarSeriesRecorded('series', true, 'clock')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(onRemind).toHaveBeenCalledTimes(1)
    const request = onDue.mock.calls[0][0]
    expect(request.timing).toBe('clock')
    expect(calendar.validCalendarStart(request.requestId, true)).toBe(true)
    calendar.bindCalendarRecording(request.requestId, 'scheduled')
    active.push('manual')
    await vi.advanceTimersByTimeAsync(56 * 60_000)
    expect(onEnd).not.toHaveBeenCalled()
    stop()
  })
})

describe('series and occurrence defaults on disk', () => {
  const hidden = {
    title: false,
    participants: true,
    agenda: false,
    projectId: 'missing',
    templateId: 'protokoll'
  }
  it('hides titles immediately, including in late replies, and restores them on reset', async () => {
    await calendar.refreshCalendar('manual')
    const slow = Promise.withResolvers<CalendarFetch>()
    read.mockReturnValueOnce(slow.promise)
    const previous = calendar.refreshCalendar('manual')
    calendar.setCalendarDefaults(today.key, 'series', hidden)
    expect(calendar.getCalendarSnapshot()?.events.map((e) => e.subject)).toEqual(['', ''])
    slow.resolve(week)
    await previous
    expect(calendar.getCalendarSnapshot()?.events.map((e) => e.subject)).toEqual(['', ''])
    calendar.setCalendarDefaults(today.key, 'occurrence', { ...hidden, title: true })
    await calendar.refreshCalendar('background')
    expect(calendar.getCalendarSnapshot()?.events.map((e) => e.subject)).toEqual([
      today.subject,
      ''
    ])
    calendar.setCalendarDefaults(today.key, 'occurrence', null)
    expect(calendar.getCalendarSnapshot()?.events[0].subject).toBe('')
    calendar.setCalendarDefaults(today.key, 'series', null)
    await calendar.refreshCalendar('background')
    expect(calendar.getCalendarSnapshot()?.events).toEqual(week.events)
  })
  it('applies preferences on the timer without changing other choices and hands off one local request', async () => {
    await calendar.refreshCalendar('manual')
    calendar.setCalendarSeriesRecorded('series', true)
    calendar.setCalendarMeetingRecorded(tomorrow, false)
    calendar.setCalendarDefaults(today.key, 'series', hidden)
    vi.resetModules()
    calendar = await import('./calendar')
    await calendar.refreshCalendar('manual')
    expect(calendar.getCalendarSelection()).toMatchObject({
      series: ['series'],
      skipped: [tomorrow.key],
      seriesDefaults: { series: hidden },
      seriesProjects: {}
    })
    expect(calendar.getNextCalendarRecording()?.subject).toBe('')
    const onDue = vi.fn()
    const stop = calendar.watchCalendar({
      testing: true,
      recording: () => false,
      activeRecordingIds: () => [],
      onDue,
      onEnd: vi.fn(),
      onRemind: vi.fn()
    })
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    const request = onDue.mock.calls[0][0]
    expect(request).toMatchObject({
      title: 'Möte från kalendern',
      templateId: 'protokoll',
      projectId: '',
      timing: 'clock'
    })
    expect(calendar.validCalendarStart(request.requestId, false)).toBe(true)
    calendar.bindCalendarRecording(request.requestId, 'mine')
    expect(calendar.takeCalendarInvitation('another')).toBeUndefined()
    expect(calendar.takeCalendarInvitation('mine')).toMatchObject({
      event: { key: today.key, subject: '' },
      defaults: hidden
    })
    expect(calendar.takeCalendarInvitation('mine')).toBeUndefined()
    stop()
  })
  it.each([true, false])(
    'requires the same calendar agenda approval at capture (unchanged: %s)',
    async (unchanged) => {
      await calendar.refreshCalendar('manual')
      calendar.setCalendarMeetingRecorded(today, true)
      const approved = { ...hidden, agenda: true, agendaRoute: 'a'.repeat(64) }
      calendar.setCalendarDefaults(today.key, 'series', approved)
      const onDue = vi.fn()
      const stop = calendar.watchCalendar({
        testing: true,
        recording: () => false,
        activeRecordingIds: () => [],
        onDue,
        onEnd: vi.fn(),
        onRemind: vi.fn()
      })
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      calendar.bindCalendarRecording(onDue.mock.calls[0][0].requestId, 'mine')
      if (!unchanged)
        calendar.setCalendarDefaults(today.key, 'occurrence', {
          ...approved,
          agendaRoute: 'b'.repeat(64)
        })
      const selected = calendar.takeCalendarInvitation('mine')?.defaults
      expect(selected?.agenda).toBe(true)
      expect(selected?.agendaRoute).toBe(unchanged ? approved.agendaRoute : undefined)
      stop()
    }
  )
  it('checks both the saved rules and the current opt-in before a protected read', async () => {
    await calendar.refreshCalendar('manual')
    calendar.setCalendarMeetingRecorded(today, true)
    calendar.setCalendarDefaults(today.key, 'occurrence', hidden)
    const onDue = vi.fn()
    const stop = calendar.watchCalendar({
      testing: true,
      recording: () => false,
      activeRecordingIds: () => [],
      onDue,
      onEnd: vi.fn(),
      onRemind: vi.fn()
    })
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    const request = onDue.mock.calls[0][0]
    calendar.setCalendarDefaults(today.key, 'occurrence', { ...hidden, agenda: true })
    expect(calendar.validCalendarStart(request.requestId, false)).toBe(false)
    calendar.setCalendarDefaults(today.key, 'occurrence', hidden)
    calendar.bindCalendarRecording(request.requestId, 'mine')
    calendar.setCalendarDefaults(today.key, 'occurrence', {
      ...hidden,
      participants: false,
      agenda: true
    })
    expect(calendar.takeCalendarInvitation('mine')).toBeUndefined()
    stop()
  })
  it('rejects unknown occurrences and invalid field choices without modifying the saved rule', async () => {
    await calendar.refreshCalendar('manual')
    calendar.setCalendarDefaults(today.key, 'series', hidden)
    expect(() => calendar.setCalendarDefaults('removed', 'series', null)).toThrow()
    expect(() =>
      calendar.setCalendarDefaults(today.key, 'series', {
        ...hidden,
        participants: 1 as unknown as boolean
      })
    ).toThrow()
    expect(calendar.getCalendarSelection().seriesDefaults?.series).toEqual(hidden)
  })
})
