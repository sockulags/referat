import { useState, type JSX } from 'react'
import { CalendarDefaultsButton } from './CalendarDefaults'
import type { CalendarEvent, Project } from '../../../shared/types'
import {
  calendarTiming,
  calendarCallApp,
  isRecorded,
  START_GRACE_MS,
  todayMeetings
} from '../../../shared/calendar'
import { clock } from '../calendarTime'
import { strings } from '../strings'
import type { CalendarState } from '../useCalendar'
import { TimingChoice, TimingHelp } from './CalendarCall'
import { IconRepeat, IconRetry } from './icons'
import { Button, IconButton } from './ui/Button'
import { Card } from './ui/Card'
import { Toggle } from './ui/Toggle'

const VISIBLE_MEETINGS = 3

/** Every row here controls one occurrence. Series rules stay in Calendar. */
export function TodayMeetings({
  calendar,
  projects
}: {
  calendar: CalendarState
  projects: Project[]
}): JSX.Element {
  const { snapshot, now, refreshing, refresh, setMeeting } = calendar
  const [expanded, setExpanded] = useState(false)
  const { earlier, remaining } = todayMeetings(snapshot?.events ?? [], now)
  const t = strings.calendar
  const problem = snapshot?.problem
  const visible = expanded ? remaining : remaining.slice(0, VISIBLE_MEETINGS)

  const row = (event: CalendarEvent): JSX.Element => {
    const title = event.subject || t.untitled
    const time = clock(event.start)
    const start = Date.parse(event.start)
    const finished = Date.parse(event.end) <= now.getTime()
    const ongoing = !finished && start <= now.getTime()
    const selectable = !finished && now.getTime() < start + START_GRACE_MS
    const selected = !!snapshot && isRecorded(event, snapshot.selection)
    const timing = snapshot ? calendarTiming(event, snapshot.selection) : 'clock'
    const app = calendarCallApp(event)
    const meta = [
      ongoing ? t.ongoing : '',
      app === 'zoom' ? t.zoom : app === 'teams' ? t.teams : event.location
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <li key={event.key} className="flex items-center gap-4 px-4 py-2.5">
        <time dateTime={event.start} className="shrink-0 text-[13px] tabular-nums text-fg-muted">
          {time}–{clock(event.end)}
        </time>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-fg" title={title}>
              {title}
            </span>
            {event.recurring && (
              <span role="img" aria-label={t.recurring} className="shrink-0 text-fg-subtle">
                <IconRepeat size={14} />
              </span>
            )}
          </div>
          {meta && <p className="mt-0.5 truncate text-xs text-fg-muted">{meta}</p>}
        </div>
        {!finished && snapshot && (
          <CalendarDefaultsButton event={event} projects={projects} snapshot={snapshot} compact />
        )}
        {!finished && (app || timing === 'call') ? (
          <TimingChoice
            event={event}
            now={now}
            recorded={selected}
            timing={timing}
            onChange={(on, mode) => setMeeting(event, on, mode)}
          />
        ) : (
          selectable && (
            <Toggle
              label={selected ? t.selected : t.automatic}
              ariaLabel={t.toggle(title, time)}
              checked={selected}
              onChange={(on) => setMeeting(event, on)}
            />
          )
        )}
      </li>
    )
  }

  return (
    <section className="mt-7" aria-labelledby="today-heading">
      <div className="mb-2 flex items-center justify-between">
        <h2
          id="today-heading"
          className="text-sm font-semibold text-fg-muted uppercase tracking-wide"
        >
          {t.todayHeading}
        </h2>
        <IconButton
          label={t.refresh}
          size="sm"
          onClick={refresh}
          disabled={!snapshot || refreshing}
        >
          <IconRetry size={17} />
        </IconButton>
      </div>
      {!snapshot ? (
        <div className="skeleton h-4 w-48 rounded" />
      ) : (
        <>
          {problem && (
            <p role="status" className="mb-2 text-sm text-fg-muted">
              {earlier.length + remaining.length > 0
                ? t.stale
                : problem.status === 'unavailable'
                  ? t.todayUnavailable
                  : t.errorTitle}
            </p>
          )}
          {remaining.length ? (
            <Card>
              <ul className="divide-y divide-border">{visible.map(row)}</ul>
              {remaining.length > VISIBLE_MEETINGS && (
                <div className="border-t border-border px-1 py-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={expanded}
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? t.fewer : t.more(remaining.length - VISIBLE_MEETINGS)}
                  </Button>
                </div>
              )}
            </Card>
          ) : (
            !problem && (
              <p className="text-sm text-fg-muted">{earlier.length ? t.todayDone : t.todayEmpty}</p>
            )
          )}
          {remaining.some(
            (event) =>
              calendarCallApp(event) || calendarTiming(event, snapshot.selection) === 'call'
          ) && <TimingHelp />}
          {remaining.some((event) => isRecorded(event, snapshot.selection)) && (
            <p className="mt-2 text-xs leading-relaxed text-fg-subtle">{t.todayHint}</p>
          )}
          {earlier.length > 0 && (
            <details className="mt-2">
              <summary className="w-fit cursor-pointer rounded py-1 text-[13px] text-fg-muted hover:text-fg focus-visible:outline-ring">
                {t.earlier(earlier.length)}
              </summary>
              <ul className="divide-y divide-border">{earlier.map(row)}</ul>
            </details>
          )}
        </>
      )}
    </section>
  )
}
