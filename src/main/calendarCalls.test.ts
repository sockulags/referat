import { describe, expect, it } from 'vitest'
import { CalendarCalls, callCandidate, type CallSignal } from './calendarCalls'
import { EMPTY_SELECTION } from '../shared/calendar'

const zoom: CallSignal = { app: 'zoom', startedAt: 5000 }
const teams: CallSignal = { app: 'teams', startedAt: 5000 }
const browser: CallSignal = { app: 'browser', startedAt: 5000 }

describe('calendar call candidates', () => {
  it('requires two recent observations and expires stale signals', () => {
    const calls = new CalendarCalls()
    calls.observe([zoom], false, 5000)
    expect(calls.active(5000)).toBeUndefined()
    calls.observe([zoom], false, 30000)
    expect(calls.active(30000)).toBeUndefined()
    calls.observe([zoom], false, 35000)
    expect(calls.active(35000)).toEqual(zoom)
    expect(calls.active(50000)).toBeUndefined()
    calls.observe(null, false, 51000)
    calls.observe([zoom], false, 56000)
    expect(calls.active(56000)).toBeUndefined()
  })

  it('does not adopt a browser, a simultaneous call or a session from an ongoing recording', () => {
    const calls = new CalendarCalls()
    for (const now of [5000, 10000]) calls.observe([browser], false, now)
    expect(calls.active(10000)).toBeUndefined()
    calls.observe([zoom, teams], false, 15000)
    for (const now of [20000, 25000]) calls.observe([zoom], false, now)
    expect(calls.active(25000)).toBeUndefined()
    calls.observe([teams], true, 30000)
    for (const now of [35000, 40000]) calls.observe([teams], false, now)
    expect(calls.active(40000)).toBeUndefined()
  })

  it('requires an enabled, unskipped meeting with the right app and a start inside the window', () => {
    const event = {
      key: 'm',
      seriesId: 's',
      subject: 'Budget',
      recurring: true,
      location: 'https://zoom.us/j/123',
      teamsUrl: '',
      start: new Date(605000).toISOString(),
      end: new Date(1000000).toISOString()
    }
    const selection = { ...EMPTY_SELECTION, series: ['s'], callSeries: ['s'] }
    expect(callCandidate([event], selection, zoom, 5000)).toBe(event)
    expect(callCandidate([event], selection, teams, 5000)).toBeUndefined()
    expect(callCandidate([event], selection, { ...zoom, startedAt: 4999 }, 5000)).toBeUndefined()
    expect(callCandidate([event], selection, zoom, 1000000)).toBeUndefined()
    expect(callCandidate([event], { ...selection, skipped: ['m'] }, zoom, 5000)).toBeUndefined()
    expect(callCandidate([event], { ...selection, callSeries: [] }, zoom, 5000)).toBeUndefined()
  })
})
