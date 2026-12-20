import { useState, type JSX } from 'react'
import { calendarCallApp, START_GRACE_MS } from '../../../shared/calendar'
import type { CalendarCallOffer, CalendarEvent, CalendarTiming } from '../../../shared/types'
import { clock } from '../calendarTime'
import { strings } from '../strings'
import { useApp } from '../store'
import { beginCalendarRecording } from '../useCalendarRecordings'
import { ConsentButton } from './ConsentButton'
import { Button } from './ui/Button'
import { Select } from './ui/Field'

export function TimingChoice({
  event,
  series = false,
  recorded,
  timing,
  now,
  onChange
}: {
  event: CalendarEvent
  series?: boolean
  recorded: boolean
  timing: CalendarTiming
  now: Date
  onChange: (on: boolean, timing?: CalendarTiming) => void
}): JSX.Element {
  const enabled = useApp((s) => s.settings?.detectCalls)
  const t = strings.calendar
  const canFollow = enabled && !!calendarCallApp(event)
  const late = !series && now.getTime() >= Date.parse(event.start) + START_GRACE_MS
  const title = event.subject || strings.recording.untitled
  return (
    <div className="shrink-0">
      <Select
        aria-label={t.choice(title, clock(event.start), series)}
        value={recorded ? timing : 'off'}
        onChange={(e) => {
          const value = e.target.value
          if (value === 'off') onChange(false)
          else if (value === 'clock' || value === 'call') onChange(true, value)
        }}
      >
        <option value="off">{series ? t.seriesOff : t.off}</option>
        <option value="clock" disabled={late}>
          {series ? t.seriesClock : t.clock}
        </option>
        <option value="call" disabled={!canFollow}>
          {series ? t.seriesCall : t.call}
        </option>
      </Select>
      {recorded && timing === 'call' && !canFollow && (
        <p className="mt-1 text-xs text-fg-muted">{t.manualOnly}</p>
      )}
    </div>
  )
}

export function TimingHelp(): JSX.Element {
  const enabled = useApp((s) => s.settings?.detectCalls)
  return (
    <p className="mt-2 text-xs leading-relaxed text-fg-muted">
      {enabled ? strings.calendar.timingHelp : strings.calendar.detectionOff}
    </p>
  )
}

export function CallConfirmation({ offer }: { offer: CalendarCallOffer }): JSX.Element | null {
  const t = strings.calendar
  const toast = useApp((s) => s.toast)
  const dismissed = useApp((s) => s.dismissedCallOffer)
  const dismiss = useApp((s) => s.dismissCallOffer)
  const [busy, setBusy] = useState(false)
  const enabled = useApp((s) => s.settings?.detectCalls)
  if (dismissed === offer.id || !enabled) return null

  const confirm = async (): Promise<void> => {
    setBusy(true)
    try {
      const request = await window.api.confirmCalendarCall(offer.id, offer.eventKey)
      if (!request) toast(t.noLongerAvailable, 'error')
      else await beginCalendarRecording(request)
    } catch {
      toast(t.noLongerAvailable, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label={t.confirmHeading}
      className="mb-5 rounded-xl border border-border-strong bg-surface px-5 py-4 shadow-card"
    >
      <h2 className="text-[15px] font-semibold text-fg">
        {t.confirm(offer.app, offer.title, clock(offer.start))}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-fg-muted">{t.confirmBody}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" loading={busy} onClick={() => void confirm()}>
          {t.confirmRecord}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => dismiss(offer.id)}>
          {strings.home.call.dismiss}
        </Button>
        <ConsentButton />
      </div>
    </section>
  )
}
