// Windows identifies microphone sessions, never the invitation. A unique
// candidate can be offered for confirmation, never started on that evidence.
import type { CalendarEvent, CalendarSelection, CallApp } from '../shared/types'
import { calendarCallApp, calendarTiming, isRecorded } from '../shared/calendar'

export interface CallSignal {
  app: CallApp
  startedAt: number
}

const EARLY_MS = 10 * 60_000
const FRESH_MS = 12_000 // slightly over two five-second polls

export function callCandidate(
  events: CalendarEvent[],
  selection: CalendarSelection,
  signal: CallSignal,
  now: number
): CalendarEvent | undefined {
  // Consider competing invitations even when only one was selected.
  const possible = events.filter(
    (event) =>
      calendarCallApp(event) === signal.app &&
      Date.parse(event.start) - EARLY_MS <= signal.startedAt &&
      signal.startedAt < Date.parse(event.end)
  )
  if (possible.length !== 1) return
  const event = possible[0]
  if (now < signal.startedAt || now >= Date.parse(event.end)) return
  if (isRecorded(event, selection) && calendarTiming(event, selection) === 'call') return event
  return undefined
}

function sameSignal(a: CallSignal, b: CallSignal): boolean {
  return a.app === b.app && a.startedAt === b.startedAt
}

/** Two consecutive samples to propose a call. Never recycle a signal seen
 * during recording, even if a different meeting begins in the same app. */
export class CalendarCalls {
  private previous: CallSignal[] | null = null
  private sampledAt = 0
  private blocked: CallSignal[] = []
  private current?: CallSignal

  observe(signals: CallSignal[] | null, recording: boolean, now: number): boolean {
    const old = this.current
    this.current = undefined
    if (signals) {
      this.blocked = this.blocked.filter((s) => signals.some((item) => sameSignal(s, item)))
      if (recording || signals.length > 1) this.blocked = signals
      const signal = signals[0]
      if (
        signal &&
        signal.app !== 'browser' &&
        !this.blocked.length &&
        this.previous?.length === 1 &&
        sameSignal(signal, this.previous[0]) &&
        now - this.sampledAt <= FRESH_MS
      )
        this.current = signal
    }
    this.sampledAt = now
    this.previous = signals
    return old?.app !== this.current?.app || old?.startedAt !== this.current?.startedAt
  }

  active(now: number): CallSignal | undefined {
    if (now >= this.sampledAt && now - this.sampledAt <= FRESH_MS) return this.current
    return undefined
  }
}

/** A registry failure isn't evidence that the call ended. A brief loss of
 * the microphone is tolerated. A new session must never inherit the recording. */
export class FollowedCall {
  private missing = 0
  private failures = 0

  constructor(readonly signal: CallSignal) {}

  update(signals: CallSignal[] | null): 'continue' | 'uncertain' | 'stop' {
    if (signals === null) {
      this.missing = 0
      return ++this.failures === 2 ? 'uncertain' : 'continue'
    }
    this.failures = 0
    if (signals.some((s) => sameSignal(s, this.signal))) {
      this.missing = 0
      return 'continue'
    }
    return signals.length > 0 || ++this.missing >= 2 ? 'stop' : 'continue'
  }
}
