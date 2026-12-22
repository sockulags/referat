import { useEffect, useState } from 'react'
import type { CalendarEvent, CalendarSnapshot, CalendarTiming } from '../../shared/types'
import { useApp } from './store'
import { strings } from './strings'

export interface CalendarState {
  snapshot: CalendarSnapshot | null
  now: Date
  refreshing: boolean
  refresh: () => void
  setMeeting: (event: CalendarEvent, on: boolean, timing?: CalendarTiming) => void
  save: (change: () => Promise<unknown>) => void
}

/** A change notification only reads main's cache. Reading Outlook in response
 * would cause a refresh loop, and could overwrite a later selection. */
export function useCalendar(view: 'home' | 'calendar'): CalendarState {
  const toast = useApp((s) => s.toast)
  const [snapshot, setSnapshot] = useState<CalendarSnapshot | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    let active = true
    let revision = 0
    const sync = async (): Promise<void> => {
      const current = ++revision
      const result = await window.api.getCalendarSnapshot()
      if (active && current === revision) {
        setSnapshot(result)
        setNow(new Date())
      }
    }
    const tick = (): void => {
      if (document.hidden) return
      // Expire call offers even when the Outlook refresh is throttled.
      void sync()
      // Main throttles Outlook reads independently of this local clock.
      void window.api.refreshCalendar('background')
    }
    const unsubscribe = window.api.onCalendarChanged(() => void sync())
    void sync()
    void window.api.refreshCalendar(view === 'calendar' ? 'manual' : 'background')
    const timer = setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
      unsubscribe()
    }
  }, [view])

  const refresh = (): void => {
    setRefreshing(true)
    void window.api.refreshCalendar('manual').finally(() => setRefreshing(false))
  }
  const save = (change: () => Promise<unknown>): void => {
    void change().catch(() => toast(strings.calendar.saveFailed, 'error'))
  }

  return {
    snapshot,
    now,
    refreshing,
    refresh,
    setMeeting: (event, on, timing) =>
      save(() => window.api.setCalendarMeetingRecorded(event, on, timing)),
    save
  }
}
