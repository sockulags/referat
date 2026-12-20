import { useEffect, useRef, useState, type JSX } from 'react'
import { importDestinations, importRoutes } from '../../../shared/mediaImport'
import { resolveStartTemplateId } from '../../../shared/projects'
import type { AppSettings, Project } from '../../../shared/types'
import type { Inspection } from '../audio/importAudio'
import { formatDuration } from '../format'
import { strings } from '../strings'
import { useApp } from '../store'
import { Button } from './ui/Button'
import { Input, Select } from './ui/Field'
import { Modal } from './ui/Modal'
import { IconImport } from './icons'

const copy = strings.importRecording

/** datetime-local is the wall clock in the user's time zone, including DST. */
function localTime(ms: number): string {
  const date = new Date(ms)
  return new Date(ms - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

// A detached media element can keep playing after the dialog is closed.
function previewRef(element: HTMLAudioElement | null): (() => void) | undefined {
  if (!element) return
  return () => element.pause()
}

export function ImportRecording({
  project,
  projects,
  templateId,
  settings
}: {
  project?: Project
  projects: Project[]
  templateId: string
  settings: AppSettings
}): JSX.Element {
  const picker = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const [projectId, setProjectId] = useState(project?.id ?? '')
  const [template, setTemplate] = useState(templateId)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [inspection, setInspection] = useState<Inspection>()
  const [url, setUrl] = useState('')
  const [percent, setPercent] = useState<number>()
  const [failed, setFailed] = useState(false)
  const job = useRef<AbortController | null>(null)
  const navigate = useApp((s) => s.navigate)
  const setFilter = useApp((s) => s.setProjectFilter)
  const busy = percent !== undefined
  const valid = inspection && 'duration' in inspection
  const created = new Date(date)
  const validDate = !Number.isNaN(created.getTime()) && date === localTime(created.getTime())

  useEffect(() => {
    if (!file) return
    const controller = new AbortController()
    const { signal } = controller
    let preview = ''
    void import('../audio/importAudio')
      .then(async ({ inspectFile }) => {
        const result = await inspectFile(file, signal)
        if (signal.aborted) return
        if ('duration' in result) {
          preview = URL.createObjectURL(file)
          setUrl(preview)
        }
        setInspection(result)
      })
      .catch(() => {
        if (!signal.aborted) setInspection({ error: 'invalid' })
      })
    return () => {
      controller.abort()
      job.current?.abort()
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [file])

  const choose = (value: File): void => {
    setFailed(false)
    setInspection(undefined)
    setUrl('')
    setProjectId(project?.id ?? '')
    setTemplate(templateId)
    setTitle(value.name.replace(/\.[^.]*$/, '').slice(0, 200))
    setDate(localTime(value.lastModified))
    setFile(value)
  }

  const close = (): void => {
    if (percent === 100) return
    job.current?.abort()
    job.current = null
    setPercent(undefined)
    setFile(undefined)
  }

  const start = async (): Promise<void> => {
    if (!file || !valid || !validDate || !title.trim() || job.current) return
    const controller = new AbortController()
    job.current = controller
    setFailed(false)
    setPercent(0)
    try {
      const { importAudio } = await import('../audio/importAudio')
      const id = await importAudio(
        file,
        inspection.duration,
        {
          title,
          templateId: template,
          projectId,
          createdAt: created.toISOString(),
          routes: importRoutes(settings)
        },
        controller.signal,
        setPercent
      )
      if (controller.signal.aborted) return
      if (projectId !== (project?.id ?? '')) setFilter(projectId || 'none')
      navigate('meeting', id)
    } catch {
      if (!controller.signal.aborted) {
        job.current = null
        setPercent(undefined)
        setFailed(true)
      }
    }
  }

  return (
    <>
      <input
        ref={picker}
        hidden
        type="file"
        accept=".wav,.mp3,.mp4"
        aria-label={copy.choose}
        onChange={(e) => {
          const next = e.target.files?.[0]
          if (next) choose(next)
          e.target.value = ''
        }}
      />
      <Button
        size="sm"
        variant="ghost"
        iconLeft={<IconImport size={16} />}
        onClick={() => picker.current?.click()}
      >
        {copy.open}
      </Button>
      {file && (
        <Modal
          open
          onClose={close}
          title={copy.open}
          widthClass="max-w-lg"
          footer={
            <>
              <Button variant="ghost" disabled={percent === 100} onClick={close}>
                {strings.common.cancel}
              </Button>
              {valid && (
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={!validDate || !title.trim()}
                  onClick={start}
                >
                  {busy ? copy.preparing : copy.start}
                </Button>
              )}
            </>
          }
        >
          <div className="flex flex-col gap-3 max-h-[calc(100vh-11rem)] overflow-y-auto p-1 -mx-1 dark:scheme-dark">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium" title={file.name}>
                  {file.name}
                </p>
                <p className="text-xs text-fg-muted">
                  {file.size < 1e6
                    ? Math.ceil(file.size / 1000) + ' kB'
                    : (file.size / 1e6).toLocaleString('sv-SE', { maximumFractionDigits: 2 }) +
                      ' MB'}
                  {valid && ' · ' + formatDuration(inspection.duration)}
                </p>
              </div>
              {!busy && (
                <Button size="sm" onClick={() => picker.current?.click()}>
                  {copy.change}
                </Button>
              )}
            </div>
            {!inspection && (
              <p role="status" className="text-sm text-fg-muted">
                {copy.checking}
              </p>
            )}
            {inspection && 'error' in inspection && (
              <p role="alert" className="text-sm text-danger">
                {copy[inspection.error]}
              </p>
            )}
            {busy && (
              <div>
                <p className="text-sm">
                  {copy.local} · {percent} %
                </p>
                <div
                  role="progressbar"
                  aria-valuenow={percent}
                  aria-label={copy.local}
                  className="mt-2 overflow-hidden rounded-full h-1.5 bg-border"
                >
                  <div
                    className="bg-accent h-full transition-[width]"
                    style={{ width: percent + '%' }}
                  />
                </div>
              </div>
            )}
            {valid && !busy && (
              <>
                <audio
                  ref={previewRef}
                  aria-label={copy.listen}
                  controls
                  controlsList="nodownload"
                  preload="metadata"
                  className="h-9 w-full"
                  src={url}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label={copy.title}
                    value={title}
                    maxLength={200}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                  <Input
                    label={copy.date}
                    type="datetime-local"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                  <Select
                    label={copy.project}
                    value={projectId}
                    onChange={(e) => {
                      const id = e.target.value
                      setProjectId(id)
                      setTemplate(
                        resolveStartTemplateId(settings.summary.templates, {
                          project: projects.find((p) => p.id === id),
                          lastUsed: settings.summary.defaultTemplateId
                        })
                      )
                    }}
                  >
                    <option value="">{strings.projects.none}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                  <Select
                    label={strings.home.summaryTemplate}
                    value={template}
                    onChange={(e) => setTemplate(e.target.value)}
                  >
                    {settings.summary.templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </div>
                {!validDate && (
                  <p role="alert" className="text-sm text-danger">
                    {copy.invalidDate}
                  </p>
                )}
                <dl className="rounded-xl bg-surface-2 px-3 py-2 text-[13px]">
                  {importDestinations(settings).map(([label, where]) => (
                    <div key={label} className="flex justify-between gap-3 py-0.5">
                      <dt className="text-fg-muted shrink-0">{label}</dt>
                      <dd className="break-all text-right">{where}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-xs text-fg-muted leading-relaxed">{copy.hint}</p>
                {failed && (
                  <p role="alert" className="text-sm text-danger">
                    {copy.failed}
                  </p>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
