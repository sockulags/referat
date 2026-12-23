import { useState, type JSX } from 'react'
import {
  calendarProject,
  calendarDefaults,
  DEFAULT_CALENDAR_FIELDS
} from '../../../shared/calendar'
import { summaryDestination } from '../../../shared/mediaImport'
import { resolveStartTemplateId } from '../../../shared/projects'
import type {
  CalendarDefaults,
  CalendarEvent,
  CalendarSnapshot,
  Project
} from '../../../shared/types'
import { clock, when } from '../calendarTime'
import { useApp } from '../store'
import { strings } from '../strings'
import { IconSettings } from './icons'
import { Button, IconButton } from './ui/Button'
import { Modal } from './ui/Modal'
import { Select } from './ui/Field'
import { Toggle } from './ui/Toggle'

interface Props {
  event: CalendarEvent
  snapshot: CalendarSnapshot
  projects: Project[]
  series?: boolean
  compact?: boolean
}

export function CalendarDefaultsButton(props: Props): JSX.Element {
  const [open, setOpen] = useState(false)
  const { event, series, compact } = props
  const t = strings.calendar
  const label = t.editDefaults(event.subject || t.untitled, clock(event.start), !!series)
  return (
    <>
      {compact ? (
        <IconButton label={label} size="sm" onClick={() => setOpen(true)}>
          <IconSettings size={16} />
        </IconButton>
      ) : (
        <button
          type="button"
          aria-label={label}
          className="mt-1 shrink-0 rounded text-xs font-medium text-accent hover:underline focus-visible:outline-ring"
          onClick={() => setOpen(true)}
        >
          {series ? t.seriesOptions : t.options}
        </button>
      )}
      {open && <DefaultsDialog {...props} close={() => setOpen(false)} />}
    </>
  )
}

function DefaultsDialog({
  event,
  series,
  projects,
  snapshot,
  close
}: Props & { close: () => void }): JSX.Element {
  const t = strings.calendar
  const toast = useApp((s) => s.toast)
  const summary = useApp((s) => s.settings?.summary)
  const selection = snapshot.selection
  const [key, setKey] = useState(series ? '' : event.key)
  const selected = snapshot.events.find((e) => e.key === key) ?? event
  const [draft, setDraft] = useState<CalendarDefaults | null>()
  const [busy, setBusy] = useState(false)
  const inherited =
    selected.recurring && key
      ? calendarDefaults(selected, selection, true)
      : DEFAULT_CALENDAR_FIELDS
  const values = draft === null ? inherited : (draft ?? calendarDefaults(selected, selection, !key))
  const change = (patch: Partial<CalendarDefaults>): void => setDraft({ ...values, ...patch })
  const auto = calendarProject(projects, selected, selection, { ...values, projectId: undefined })
  const remembered = 'id' in auto ? auto.id : undefined
  const autoName = projects.find((p) => p.id === remembered)?.name
  const project = projects.find((p) => p.id === (values.projectId ?? remembered))
  const routeChanged = !!values.agendaRoute && values.agendaRoute !== summary?.agendaRoute
  const templates = summary?.templates ?? []
  const fallback = resolveStartTemplateId(templates, {
    project,
    lastUsed: summary?.defaultTemplateId
  })
  const name = templates.find((item) => item.id === fallback)?.name
  const missingProject = values.projectId && !project
  const missingTemplate =
    values.templateId && !templates.some((item) => item.id === values.templateId)
  const reset = !!(key
    ? selection.occurrenceDefaults?.[key]
    : selection.seriesDefaults?.[event.seriesId])
  const now = new Date()
  const save = async (): Promise<void> => {
    if (draft === undefined || busy) return
    setBusy(true)
    try {
      await window.api.setCalendarDefaults(
        key || event.key,
        key ? 'occurrence' : 'series',
        draft && routeChanged ? { ...draft, agendaRoute: undefined } : draft
      )
      close()
    } catch {
      toast(t.saveFailed, 'error')
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={close}
      title={series ? t.seriesOptions : t.options}
      widthClass="max-w-lg"
      footer={
        <>
          {reset && (
            <Button
              variant="ghost"
              size="sm"
              className="mr-auto"
              disabled={busy || draft === null}
              onClick={() => setDraft(null)}
            >
              {key && selected.recurring ? t.inherit : t.reset}
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={close}>
            {strings.common.cancel}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={draft === undefined}
            onClick={() => void save()}
          >
            {strings.common.save}
          </Button>
        </>
      }
    >
      <div className="max-h-[calc(100vh-10rem)] overflow-y-auto space-y-3 [@media(max-height:640px)]:space-y-2 p-1 -m-1">
        <p className="truncate font-medium text-sm">{selected.subject || t.untitled}</p>
        {series ? (
          <Select
            label={t.applies}
            value={key}
            disabled={busy || draft !== undefined}
            onChange={(e) => {
              setKey(e.target.value)
              setDraft(undefined)
            }}
          >
            <option value="">{t.entireSeries}</option>
            {snapshot.events
              .filter(
                (e) =>
                  e.recurring && e.seriesId === event.seriesId && Date.parse(e.end) > now.getTime()
              )
              .map((e) => (
                <option value={e.key} key={e.key}>
                  {t.only(when(e.start, now))}
                </option>
              ))}
          </Select>
        ) : (
          <p className="text-xs text-fg-muted">{t.only(when(event.start, now))}</p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Select
            label={t.destination}
            value={values.projectId ?? (selected.recurring ? 'auto' : '')}
            onChange={(e) =>
              change({ projectId: e.target.value === 'auto' ? undefined : e.target.value })
            }
          >
            {selected.recurring && <option value="auto">{t.autoProject(autoName)}</option>}
            <option value="">{strings.search.noProject}</option>
            {missingProject && <option value={values.projectId}>{t.missingProject}</option>}
            {projects.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select
            label={t.template}
            value={values.templateId ?? ''}
            onChange={(e) => change({ templateId: e.target.value || undefined })}
          >
            <option value="">{t.defaultTemplate(name)}</option>
            {missingTemplate && <option value={values.templateId}>{t.missingTemplate}</option>}
            {templates.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </div>
        {(missingProject || missingTemplate) && (
          <p role="status" className="text-xs text-fg-muted">
            {t.missingFallback}
          </p>
        )}
        <fieldset className="border-t border-border space-y-2.5">
          <legend className="pr-3 text-xs font-semibold text-fg-muted">{t.fields}</legend>
          <Toggle
            checked={values.title}
            onChange={(title) => change({ title })}
            label={t.titleField}
            description={values.title ? undefined : t.titleOff}
          />
          <Toggle
            checked={values.participants}
            onChange={(participants) => change({ participants })}
            label={t.participants}
          />
          <Toggle
            checked={values.agenda}
            onChange={(agenda) => change({ agenda, agendaRoute: undefined })}
            label={t.agenda}
            description={t.agendaInfo}
          />
          {values.agenda && summary?.agendaRoute && (
            <>
              <Toggle
                checked={values.agendaRoute === summary.agendaRoute}
                onChange={(on) => change({ agendaRoute: on ? summary.agendaRoute : undefined })}
                label={t.useAgenda}
                description={t.agendaDestination(summaryDestination(summary))}
              />
              {routeChanged && (
                <p role="status" className="text-xs text-fg-muted">
                  {t.agendaChanged}
                </p>
              )}
            </>
          )}
        </fieldset>
        <p className="text-xs text-fg-muted leading-relaxed">{t.privateFields}</p>
      </div>
    </Modal>
  )
}
