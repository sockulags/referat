import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  GlossaryTerm,
  MeetingDetail,
  MeetingSummary,
  TranscriptSegment
} from '../../../shared/types'
import { useApp } from '../store'
import { summaryDestination } from '../../../shared/mediaImport'
import { Toggle } from '../components/ui/Toggle'
import { Invitation } from '../components/MeetingInvitation'
import { strings } from '../strings'
import { formatRelativeDate, formatDuration, formatTimestamp } from '../format'
import { RecordingNotes } from '../components/RecordingNotes'
import type { RecordingNote } from '../../../shared/recordingNotes'
import { MinutesEditor } from '../components/MinutesEditor'
import { Markdown } from '../components/Markdown'
import type { MinutesVersion, ExportPreview } from '../../../shared/minutes'
import { ReviewText } from '../components/ReviewText'
import { ProgressSteps } from '../components/ui/ProgressSteps'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input, Select, Textarea } from '../components/ui/Field'
import { Modal } from '../components/ui/Modal'
import { ConfirmModal } from '../components/ui/ConfirmModal'
import { ErrorDetail } from '../components/ErrorDetail'
import { Spinner } from '../components/ui/Spinner'
import {
  IconPencil,
  IconCopy,
  IconCheck,
  IconDownload,
  IconSearch,
  IconAlert,
  IconRetry,
  IconClock,
  IconTrash,
  IconX,
  IconExternal
} from '../components/icons'
import { FOLLOW_UP_TEMPLATE_ID } from '../../../shared/templates'
import { useAutofocusHeading } from '../components/useAutofocusHeading'
import { AudioPlayer } from '../components/AudioPlayer'
import { ActionItems } from '../components/ActionItems'
import { QuestionsTab } from '../components/QuestionsTab'
import { useMeetingAudio } from '../audio/meetingAudio'
import { cn } from '../components/ui/cn'
import { diffWords } from '../../../shared/wordDiff'

type Tab = 'protocol' | 'transcript' | 'questions' | 'notes'

/** The DOM id of a transcript segment, so a search hit can scroll to it. */
function segmentDomId(startSec: number): string {
  return `segment-${Math.round(startSec * 1000)}`
}

export function Meeting(): JSX.Element {
  const meetingId = useApp((s) => s.meetingId)
  const toast = useApp((s) => s.toast)
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [privateNotes, setPrivateNotes] = useState<{ id: string; items: RecordingNote[] }>()
  useEffect(() => {
    if (!meetingId) return
    let cancelled = false
    window.api
      .listRecordingNotes(meetingId)
      .then((items) => {
        if (!cancelled) setPrivateNotes({ id: meetingId, items })
      })
      .catch(() => {
        if (!cancelled) toast(strings.notes.loadFailed, 'error')
      })
    return () => {
      cancelled = true
    }
  }, [meetingId, toast])
  const focus = useApp((s) => s.meetingFocus)
  const clearMeetingFocus = useApp((s) => s.clearMeetingFocus)
  // Opened from a search hit: start on its tab.
  const [tab, setTab] = useState<Tab>(focus?.tab ?? 'protocol')
  // The Fråga tab reads its questions only once it has been opened.
  const [questionsOpened, setQuestionsOpened] = useState(false)
  if (tab === 'questions' && !questionsOpened) setQuestionsOpened(true)
  const audio = useMeetingAudio(meeting)
  const focusAt = focus?.atSec
  const seek = audio.available ? audio.seek : undefined

  // Then, once the transcript is there, go to the moment the hit was found.
  useEffect(() => {
    if (!meeting || focusAt === undefined) return
    seek?.(focusAt)
    document.getElementById(segmentDomId(focusAt))?.scrollIntoView({ block: 'center' })
    clearMeetingFocus()
  }, [meeting, focusAt, seek, clearMeetingFocus])
  const playFrom = audio.available ? audio.playFrom : undefined

  const load = useCallback(async (): Promise<void> => {
    if (!meetingId) return
    try {
      const detail = await window.api.getMeeting(meetingId)
      setMeeting(detail)
    } catch {
      toast(strings.errors.loadMeeting, 'error')
    } finally {
      setLoading(false)
    }
  }, [meetingId, toast])

  useEffect(() => {
    void (async (): Promise<void> => {
      await load()
    })()
    const off = window.api.onPipelineProgress((e) => {
      if (e.meetingId !== meetingId) return
      setMeeting((prev) => (prev ? { ...prev, status: e.status } : prev))
      // When a step completes, refetch to pick up transcript/protocol/error.
      if (e.status === 'done' || e.status === 'error' || e.status === 'summarizing') void load()
    })
    return off
  }, [meetingId, load])

  const retryLoad = (): void => {
    setLoading(true)
    void load()
  }

  if (loading) return <MeetingSkeleton />
  if (!meeting) {
    return (
      <div className="mx-auto max-w-md px-5 py-16 text-center">
        <p className="text-fg-muted">{strings.errors.loadMeeting}</p>
        <Button
          variant="secondary"
          size="sm"
          className="mt-4"
          onClick={retryLoad}
          iconLeft={<IconRetry size={16} />}
        >
          {strings.common.retry}
        </Button>
      </div>
    )
  }

  const done = meeting.status === 'done'
  const isError = meeting.status === 'error'
  // Generating an extra summary must not hide the ones already there, so
  // the result view stays up for anything but a first run.
  const hasSummaries = meeting.summaries.length > 0
  const inProgress = !done && !isError && !hasSummaries
  const showResult = done || hasSummaries
  const notes = privateNotes?.id === meeting.id ? privateNotes.items : []
  const notePanel = (
    <RecordingNotes
      key={meeting.id}
      meeting={meeting}
      notes={notes}
      onPlayFrom={playFrom}
      onChanged={(items) => {
        setPrivateNotes({ id: meeting.id, items })
        if (!items.length) setTab('protocol')
      }}
    />
  )

  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <MeetingHeader meeting={meeting} onRenamed={load} />
      <Invitation key={meeting.id} meetingId={meeting.id} />

      {inProgress && <PipelinePanel meeting={meeting} />}
      {isError && <ErrorPanel meeting={meeting} onRetried={load} />}

      {!showResult && notes.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm text-fg-muted">
            {strings.notes.title} ({notes.length})
          </summary>
          {notePanel}
          {audio.available && <AudioPlayer audio={audio} transcript={meeting.transcript} />}
        </details>
      )}
      {showResult && (
        <>
          {meeting.warning && <WarningPanel warning={meeting.warning} />}

          <div className="mt-6 flex flex-wrap items-center gap-1 border-b border-border">
            <TabButton active={tab === 'protocol'} onClick={() => setTab('protocol')}>
              {strings.meeting.tabProtocol}
            </TabButton>
            <TabButton active={tab === 'transcript'} onClick={() => setTab('transcript')}>
              {strings.meeting.tabTranscript}
            </TabButton>
            <TabButton active={tab === 'questions'} onClick={() => setTab('questions')}>
              {strings.meeting.tabQuestions}
            </TabButton>
            {notes.length > 0 && (
              <TabButton active={tab === 'notes'} onClick={() => setTab('notes')}>
                {strings.notes.title} ({notes.length})
              </TabButton>
            )}
          </div>

          {tab === 'protocol' && (
            <ProtocolTab
              notes={notes}
              onPause={audio.playing ? audio.toggle : undefined}
              meeting={meeting}
              onChanged={load}
              onPlayFrom={playFrom}
            />
          )}
          {tab === 'notes' && notePanel}
          {tab === 'transcript' && (
            <TranscriptTab meeting={meeting} onChanged={load} onPlayFrom={playFrom} />
          )}
          {/* Mounted once opened, then kept while hidden, so an answer still streaming is there to come back to. */}
          {questionsOpened && (
            <div hidden={tab !== 'questions'}>
              <QuestionsTab
                onPlayFrom={playFrom}
                meeting={meeting}
                onChanged={load}
                onSummaryStarted={async () => {
                  setTab('protocol')
                  await load()
                }}
              />
            </div>
          )}

          {audio.available && <AudioPlayer audio={audio} transcript={meeting.transcript} />}
        </>
      )}
    </div>
  )
}

function MeetingHeader({
  meeting,
  onRenamed
}: {
  meeting: MeetingDetail
  onRenamed: () => void
}): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(meeting.title)
  const headingRef = useAutofocusHeading<HTMLHeadingElement>()

  const save = async (): Promise<void> => {
    const next = value.trim() || strings.recording.untitled
    setEditing(false)
    if (next !== meeting.title) {
      await window.api.renameMeeting(meeting.id, next)
      onRenamed()
    }
  }

  return (
    <div>
      {editing ? (
        <Input
          value={value}
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save()
            if (e.key === 'Escape') {
              setValue(meeting.title)
              setEditing(false)
            }
          }}
          className="text-2xl font-semibold h-12"
        />
      ) : (
        <button
          onClick={() => {
            setValue(meeting.title)
            setEditing(true)
          }}
          title={strings.meeting.renameHint}
          className="group flex items-center gap-2 text-left rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight text-fg"
          >
            {meeting.title || strings.recording.untitled}
          </h1>
        </button>
      )}
      <div className="mt-1.5 flex items-center gap-3 text-sm text-fg-muted">
        <span>{formatRelativeDate(meeting.createdAt)}</span>
        {meeting.imported && <span>{strings.importRecording.imported}</span>}
        {meeting.durationSec > 0 && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <IconClock size={14} />
            {formatDuration(meeting.durationSec)}
          </span>
        )}
      </div>
    </div>
  )
}

function PipelinePanel({ meeting }: { meeting: MeetingDetail }): JSX.Element {
  // The diarizing step is only relevant when speaker identification is enabled.
  const [showDiarizing, setShowDiarizing] = useState(false)

  useEffect(() => {
    let cancelled = false
    window.api
      .getSettings()
      .then((s) => {
        if (!cancelled) setShowDiarizing(s.diarization.enabled)
      })
      .catch(() => {
        /* fall back to the base steps */
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <Card className="mt-6 px-6 py-8 animate-fade-in">
      <div className="text-center mb-8">
        <div className="inline-flex items-center gap-2 text-accent mb-1">
          <Spinner size={18} className="text-accent" />
          <h2 className="text-base font-semibold text-fg">{strings.meeting.pipelineTitle}</h2>
        </div>
        <p className="text-sm text-fg-muted max-w-sm mx-auto">{strings.meeting.pipelineBody}</p>
      </div>
      <ProgressSteps status={meeting.status} showDiarizing={showDiarizing} />
    </Card>
  )
}

function WarningPanel({
  warning
}: {
  warning: NonNullable<MeetingDetail['warning']>
}): JSX.Element {
  return (
    <Card className="mt-6 px-6 py-5 animate-fade-in">
      <div className="flex items-start gap-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning">
          <IconAlert size={18} />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-sm font-semibold text-fg">{strings.meeting.warningTitle}</h2>
          <p className="mt-1 text-sm text-fg-muted leading-relaxed">{warning.message}</p>

          {warning.detail && <ErrorDetail detail={warning.detail} className="mt-2" />}
        </div>
      </div>
    </Card>
  )
}

function ErrorPanel({
  meeting,
  onRetried
}: {
  meeting: MeetingDetail
  onRetried: () => void
}): JSX.Element {
  const [retrying, setRetrying] = useState(false)

  const retry = async (): Promise<void> => {
    setRetrying(true)
    try {
      await window.api.retryPipeline(meeting.id)
      onRetried()
    } finally {
      setRetrying(false)
    }
  }

  return (
    <Card className="mt-6 px-6 py-7 animate-fade-in">
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
          <IconAlert size={22} />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-fg">{strings.meeting.errorTitle}</h2>
          <p className="mt-1 text-sm text-fg-muted leading-relaxed">
            {meeting.error?.message ?? strings.errors.genericTitle}
          </p>

          <div className="mt-4 flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={retry}
              loading={retrying}
              iconLeft={retrying ? undefined : <IconRetry size={16} />}
            >
              {strings.common.retry}
            </Button>
          </div>

          {meeting.error?.detail && <ErrorDetail detail={meeting.error.detail} className="mt-3" />}
        </div>
      </div>
    </Card>
  )
}

function ProtocolTab({
  notes,
  onPause,
  meeting,
  onChanged,
  onPlayFrom
}: {
  meeting: MeetingDetail
  onChanged: () => Promise<void>
  notes: RecordingNote[]
  onPause?: () => void
  /** Absent when the meeting has no recording to play. */
  onPlayFrom?: (sec: number) => void
}): JSX.Element {
  const toast = useApp((s) => s.toast)
  const [copied, setCopied] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const summaries = meeting.summaries
  const generating = meeting.status === 'summarizing'

  // Land on the summary that just arrived — it is the one the user asked for.
  const count = summaries.length
  const lastId = summaries.at(-1)?.id
  const prevCount = useRef(count)
  useEffect(() => {
    if (count > prevCount.current && lastId) setSelectedId(lastId)
    prevCount.current = count
  }, [count, lastId])

  const selected = summaries.find((s) => s.id === selectedId) ?? summaries[0]

  const actions = useRef<{ flush: () => Promise<boolean> }>(null)
  const [editor, setEditor] = useState<{ id: string; versions: MinutesVersion[] }>()
  type Format = 'md' | 'docx' | 'copy'
  const [preview, setPreview] = useState<{ id: string; format: Format; content: ExportPreview }>()
  const [sharing, setSharing] = useState(false)
  const edit = async (): Promise<void> => {
    try {
      const versions = await window.api.openMinutes(meeting.id, selected.id)
      setEditor({ id: selected.id, versions })
    } catch {
      toast(strings.minutes.openError, 'error')
    }
  }
  const prepare = async (format: Format): Promise<void> => {
    if (actions.current && !(await actions.current.flush())) return
    try {
      const content = await window.api.previewProtocol(meeting.id, selected.id)
      setPreview({ id: selected.id, format, content })
    } catch {
      toast(strings.minutes.exportError, 'error')
    }
  }
  const share = async (): Promise<void> => {
    if (!preview || sharing) return
    setSharing(true)
    const { id, format, content } = preview
    try {
      if (format === 'copy') {
        await window.api.copyProtocol(meeting.id, id, content)
        setCopied(true)
        setTimeout(() => setCopied(false), 1800)
      } else {
        const res = await window.api.exportProtocol(meeting.id, format, id, content)
        if (res.savedTo) toast(strings.meeting.exported)
      }
    } catch {
      toast(strings.minutes.exportError, 'error')
    } finally {
      setSharing(false)
      setPreview(undefined)
    }
  }

  const openEmail = async (): Promise<void> => {
    if (!selected || (actions.current && !(await actions.current.flush()))) return
    try {
      const { copied } = await window.api.openFollowUpEmail(meeting.id, selected.id)
      if (copied) toast(strings.meeting.emailCopied)
    } catch {
      toast(strings.meeting.emailFailed, 'error')
    }
  }

  const create = async (
    templateId: string,
    focus: string,
    agendaApproval?: string
  ): Promise<void> => {
    await window.api.generateSummary(meeting.id, templateId, focus, agendaApproval)
    setCreating(false)
    // Pick the new status up right away instead of waiting for the progress
    // event, so the spinner appears the moment the dialog closes.
    await onChanged()
  }

  const remove = async (): Promise<void> => {
    if (!selected) return
    await window.api.deleteSummary(meeting.id, selected.id)
    setDeleting(false)
    // Fall back to whatever is left; the id being gone resolves to the first.
    setSelectedId(null)
    await onChanged()
  }

  return (
    <div className="animate-fade-in">
      <div className="flex flex-wrap items-center gap-2 py-4">
        {summaries.length > 1 &&
          summaries.map((summary) => (
            <SummaryChip
              key={summary.id}
              summary={summary}
              active={summary.id === selected?.id}
              onClick={() => setSelectedId(summary.id)}
            />
          ))}
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setCreating(true)}
          disabled={generating}
        >
          {strings.meeting.newSummary}
        </Button>
        {generating && (
          <span className="inline-flex items-center gap-2 text-sm text-fg-muted">
            <Spinner size={14} />
            {strings.meeting.summaryGenerating}
          </span>
        )}
      </div>

      {selected ? (
        <>
          <div className="flex flex-wrap items-center gap-2 pb-4">
            <Button
              variant="secondary"
              size="sm"
              onClick={edit}
              disabled={generating}
              iconLeft={<IconPencil size={16} />}
            >
              {strings.minutes.edit}
            </Button>
            <Button
              variant={copied ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => prepare('copy')}
              iconLeft={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            >
              {copied ? strings.meeting.copied : strings.meeting.copy}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => prepare('md')}
              iconLeft={<IconDownload size={16} />}
            >
              {strings.meeting.saveMarkdown}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => prepare('docx')}
              iconLeft={<IconDownload size={16} />}
            >
              {strings.meeting.saveWord}
            </Button>
            {selected.templateId === FOLLOW_UP_TEMPLATE_ID && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void openEmail()}
                iconLeft={<IconExternal size={16} />}
              >
                {strings.meeting.openAsEmail}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDeleting(true)}
              disabled={generating}
              iconLeft={<IconTrash size={16} />}
            >
              {strings.meeting.deleteSummary}
            </Button>
          </div>

          {(selected.kind || selected.focus || selected.agendaUsed) && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 pb-3 text-sm text-fg-muted">
              {selected.agendaUsed && (
                <p data-testid="summary-agenda">{strings.calendar.agendaNotice}</p>
              )}
              {selected.kind && (
                <p data-testid="summary-kind">{strings.meeting.summaryKindLabel(selected.kind)}</p>
              )}
              {selected.focus && <p>{strings.meeting.summaryFocusLabel(selected.focus)}</p>}
            </div>
          )}

          <Card className="px-8 py-9 sm:px-10">
            <article className="mx-auto max-w-[70ch] text-[15px]">
              <ReviewText
                key={selected.id}
                source={selected.markdown}
                meeting={meeting}
                evidence={selected.evidence}
                edited={selected.edited}
                onPlayFrom={onPlayFrom}
              />
            </article>
          </Card>
        </>
      ) : (
        !generating && (
          <p className="mx-auto max-w-md py-12 text-center text-sm text-fg-muted leading-relaxed">
            {strings.meeting.summariesAllDeleted}
          </p>
        )
      )}

      {editor && (
        <MinutesEditor
          notes={notes}
          onPlayFrom={onPlayFrom}
          onPause={onPause}
          meeting={meeting}
          summaryId={editor.id}
          initial={editor.versions}
          onClose={() => setEditor(undefined)}
          onChanged={onChanged}
        />
      )}
      {preview && (
        <Modal
          open
          title={
            strings.minutes.preview +
            ' · ' +
            (preview.format === 'copy'
              ? strings.meeting.copy
              : preview.format === 'md'
                ? 'Markdown'
                : 'Word')
          }
          onClose={() => {
            if (!sharing) setPreview(undefined)
          }}
          widthClass="max-w-3xl"
          footer={
            <>
              <Button variant="secondary" disabled={sharing} onClick={() => setPreview(undefined)}>
                {strings.common.cancel}
              </Button>
              <Button loading={sharing} onClick={share}>
                {preview.format === 'copy'
                  ? strings.minutes.approveCopy
                  : strings.minutes.approveSave}
              </Button>
            </>
          }
        >
          <p className="mb-3 text-sm text-fg-muted">{strings.minutes.shareNote}</p>
          <div className="max-h-[56vh] overflow-y-auto rounded-xl bg-surface-2 p-5 text-sm text-fg break-words">
            {preview.format === 'docx' ? (
              <>
                <h2 className="font-semibold text-lg">{preview.content.title}</h2>
                <p className="italic mb-4">{preview.content.date}</p>
                <Markdown source={preview.content.markdown} />
              </>
            ) : (
              <pre className="whitespace-pre-wrap">{preview.content.markdown}</pre>
            )}
          </div>
        </Modal>
      )}
      <ActionItems
        ref={actions}
        key={`${meeting.id}:${meeting.actionItems ? 'items' : 'none'}`}
        meeting={meeting}
        onChanged={onChanged}
        onPlayFrom={onPlayFrom}
      />

      {creating && (
        <NewSummaryModal
          key={meeting.id}
          meetingId={meeting.id}
          onClose={() => setCreating(false)}
          onCreate={create}
        />
      )}
      <ConfirmModal
        open={deleting}
        onClose={() => setDeleting(false)}
        title={strings.meeting.deleteSummaryTitle}
        confirmLabel={strings.common.delete}
        onConfirm={() => void remove()}
      >
        {strings.meeting.deleteSummaryBody(selected?.templateName ?? '')}
      </ConfirmModal>
    </div>
  )
}

/** One summary in the picker: the template it came from, plus its focus. */
function SummaryChip({
  summary,
  active,
  onClick
}: {
  summary: MeetingSummary
  active: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={summary.focus || undefined}
      className={cn(
        'h-8 max-w-[16rem] truncate rounded-full px-3.5 text-sm font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        active ? 'bg-fg text-bg' : 'bg-surface-2 text-fg-muted hover:text-fg'
      )}
    >
      {summary.templateName}
      {summary.agendaUsed && <span className="opacity-70"> · {strings.calendar.agenda}</span>}
      {summary.manual && <span className="opacity-70"> · {strings.evidence.edited}</span>}
      {summary.focus && <span className="opacity-70"> · {summary.focus}</span>}
    </button>
  )
}

/**
 * Ask for one more summary of the same meeting. The focus box is the answer to
 * a long meeting that covered several things: the same template, narrowed to
 * the part this reader actually cares about.
 */
function NewSummaryModal({
  meetingId,
  onClose,
  onCreate
}: {
  meetingId: string
  onClose: () => void
  onCreate: (templateId: string, focus: string, agendaApproval?: string) => Promise<void>
}): JSX.Element | null {
  const settings = useApp((s) => s.settings)
  const templates = settings?.summary.templates ?? []
  const [templateId, setTemplateId] = useState('')
  const [focus, setFocus] = useState('')
  const [busy, setBusy] = useState(false)

  const route = settings?.summary.agendaRoute
  const [preview, setPreview] = useState<{ route: string; text: string; approval: string }>()
  const [approval, setApproval] = useState<string>()
  const excerpt = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (approval) excerpt.current?.scrollIntoView({ block: 'nearest' })
  }, [approval])
  useEffect(() => {
    if (!route) return
    let current = true
    void window.api
      .getAgendaPreview(meetingId, route)
      .then((value) => {
        if (current && value) setPreview({ ...value, route })
      })
      .catch(() => {
        /* An optional invitation must never prevent an ordinary summary. */
      })
    return () => {
      current = false
    }
  }, [meetingId, route])
  const agenda = preview?.route === route ? preview : undefined
  const chosen = templateId || templates[0]?.id || ''

  const submit = async (): Promise<void> => {
    if (!chosen) return
    setBusy(true)
    try {
      await onCreate(chosen, focus.trim(), approval === agenda?.approval ? approval : undefined)
      setFocus('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      widthClass="max-w-lg"
      title={strings.meeting.newSummaryTitle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {strings.common.cancel}
          </Button>
          <Button variant="primary" onClick={() => void submit()} disabled={busy || !chosen}>
            {strings.meeting.newSummaryCreate}
          </Button>
        </>
      }
    >
      <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-1 -m-1">
        <p className="text-sm text-fg-muted">{strings.meeting.newSummaryIntro}</p>
        <div className="mt-4 flex flex-col gap-4">
          <Select
            label={strings.meeting.newSummaryTemplate}
            value={chosen}
            onChange={(e) => setTemplateId(e.target.value)}
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <Textarea
            label={strings.meeting.newSummaryFocus}
            hint={strings.meeting.newSummaryFocusHint}
            placeholder={strings.meeting.newSummaryFocusPlaceholder}
            value={focus}
            onChange={(e) => setFocus(e.target.value)}
            rows={agenda ? 2 : 3}
          />
          {agenda && settings && (
            <div className="space-y-2 border-t border-border pt-3">
              <Toggle
                checked={approval === agenda.approval}
                onChange={(on) => setApproval(on ? agenda.approval : undefined)}
                label={strings.calendar.useAgendaOnce}
                description={strings.calendar.agendaDestination(
                  summaryDestination(settings.summary)
                )}
              />
              {approval === agenda.approval && (
                <div ref={excerpt} className="rounded-lg bg-surface-2 p-3 text-xs">
                  <p className="font-medium mb-1">{strings.calendar.agendaPreview}</p>
                  <p
                    tabIndex={0}
                    className="max-h-28 overflow-auto whitespace-pre-wrap wrap-anywhere"
                  >
                    {agenda.text}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

/** A selection inside the transcript, with where to float the action button. */
interface TranscriptSelection {
  text: string
  top: number
  left: number
}

/**
 * Watch for text selected inside `ref`. This is what makes the glossary worth
 * keeping up to date: the misheard word is right there in the transcript, so
 * adding it should cost one selection and one click.
 */
function useTranscriptSelection(
  ref: React.RefObject<HTMLDivElement | null>
): [TranscriptSelection | null, () => void] {
  const [selection, setSelection] = useState<TranscriptSelection | null>(null)
  const clear = useCallback(() => setSelection(null), [])

  useEffect(() => {
    const read = (): void => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return setSelection(null)
      const text = sel.toString().trim()
      // Anything longer than a phrase is a copy gesture, not a term.
      if (!text || text.length > 80) return setSelection(null)
      const range = sel.getRangeAt(0)
      if (!ref.current?.contains(range.commonAncestorContainer)) return setSelection(null)
      const rect = range.getBoundingClientRect()
      setSelection({ text, top: rect.top, left: rect.left + rect.width / 2 })
    }
    // pointerup/keyup rather than selectionchange: the selection is only
    // interesting once the user has finished making it.
    document.addEventListener('pointerup', read)
    document.addEventListener('keyup', read)
    return () => {
      document.removeEventListener('pointerup', read)
      document.removeEventListener('keyup', read)
    }
  }, [ref])

  // A scroll moves the text out from under the button; drop it rather than
  // chase the position.
  useEffect(() => {
    if (!selection) return
    const drop = (): void => setSelection(null)
    window.addEventListener('scroll', drop, true)
    return () => window.removeEventListener('scroll', drop, true)
  }, [selection])

  return [selection, clear]
}

function TranscriptTab({
  meeting,
  onChanged,
  onPlayFrom
}: {
  meeting: MeetingDetail
  onChanged: () => Promise<void>
  onPlayFrom?: (sec: number) => void
}): JSX.Element {
  const toast = useApp((s) => s.toast)
  const [query, setQuery] = useState('')
  const [renamed, setRenamed] = useState(false)
  const [glossaryChanged, setGlossaryChanged] = useState(false)
  const [terms, setTerms] = useState<GlossaryTerm[]>([])
  const [pending, setPending] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [selection, clearSelection] = useTranscriptSelection(listRef)
  const segments = useMemo(() => meeting.transcript?.segments ?? [], [meeting.transcript])
  const speakers = meeting.transcript?.speakers
  const suggestions = meeting.transcript?.speakerSuggestions

  const [projectName, setProjectName] = useState<string | undefined>(undefined)
  const projectId = meeting.projectId
  // This meeting sees the global terms plus its project's own.
  const applies = useCallback(
    (all: GlossaryTerm[]): GlossaryTerm[] =>
      all.filter((t) => !t.projectId || t.projectId === projectId),
    [projectId]
  )

  const loadTerms = useCallback(async (): Promise<void> => {
    setTerms(applies(await window.api.listGlossaryTerms()))
  }, [applies])

  useEffect(() => {
    let cancelled = false
    window.api
      .listGlossaryTerms()
      .then((t) => {
        if (!cancelled) setTerms(applies(t))
      })
      .catch(() => {
        if (!cancelled) setTerms([])
      })
    if (projectId) {
      window.api
        .listProjects()
        .then((list) => {
          if (!cancelled) setProjectName(list.find((p) => p.id === projectId)?.name)
        })
        .catch(() => undefined)
    }
    return () => {
      cancelled = true
    }
  }, [applies, projectId])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return segments
    return segments.filter((s) => s.text.toLowerCase().includes(q))
  }, [segments, query])

  const renameSpeaker = async (speakerId: string, name: string): Promise<void> => {
    await window.api.renameSpeaker(meeting.id, speakerId, name)
    setRenamed(true)
    await onChanged()
  }

  const dismissSuggestion = async (speakerId: string): Promise<void> => {
    await window.api.dismissSpeakerSuggestion(meeting.id, speakerId)
    await onChanged()
  }

  const resummarize = async (): Promise<void> => {
    // The pipeline-progress events flip the meeting to 'summarizing' and back.
    await window.api.resummarize(meeting.id)
  }

  // A re-run redoes every summary the meeting has, so say so when there are
  // several — otherwise it reads as if only the protocol is refreshed.
  const updateLabel =
    meeting.summaries.length > 1 ? strings.meeting.updateSummaries : strings.meeting.updateProtocol

  const saveTerm = async (canonical: string, variant: string, scoped: boolean): Promise<void> => {
    await window.api.addGlossaryEntry(canonical, variant, scoped ? projectId : undefined)
    // Correcting the transcript is local string work, so it happens right away
    // — the user sees the fix land instead of waiting for a new protocol.
    const hits = await window.api.applyGlossary(meeting.id)
    setPending(null)
    await Promise.all([loadTerms(), onChanged()])
    if (hits && hits > 0) setGlossaryChanged(true)
    else toast(strings.meeting.glossaryNoChange)
  }

  if (segments.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-fg-muted">{strings.meeting.transcriptEmpty}</p>
    )
  }

  return (
    <div className="animate-fade-in">
      <div className="py-4">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={strings.meeting.searchTranscript}
          iconLeft={<IconSearch size={17} />}
        />
      </div>

      {renamed && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-2 px-4 py-2.5 animate-fade-in">
          <p className="text-sm text-fg-muted">{strings.meeting.speakersChangedHint}</p>
          <Button variant="secondary" size="sm" onClick={() => void resummarize()}>
            {updateLabel}
          </Button>
        </div>
      )}

      {glossaryChanged && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-2 px-4 py-2.5 animate-fade-in">
          <p className="text-sm text-fg-muted">{strings.meeting.glossaryChangedHint}</p>
          <Button variant="secondary" size="sm" onClick={() => void resummarize()}>
            {updateLabel}
          </Button>
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-fg-muted">{strings.meeting.noMatches}</p>
      ) : (
        <div ref={listRef}>
          <Card className="divide-y divide-border">
            {filtered.map((seg, i) => {
              const name = seg.speaker ? (speakers?.[seg.speaker] ?? seg.speaker) : undefined
              // A suggestion is only shown while the speaker still has its
              // default name — a confirmed rename always wins.
              const suggestedName =
                seg.speaker && name && isDefaultSpeakerName(name)
                  ? suggestions?.[seg.speaker]
                  : undefined
              return (
                <SegmentRow
                  key={`${seg.startSec}-${i}`}
                  segment={seg}
                  query={query}
                  speakerName={name}
                  suggestedName={suggestedName}
                  onRenameSpeaker={renameSpeaker}
                  onDismissSuggestion={dismissSuggestion}
                  onPlayFrom={onPlayFrom}
                />
              )
            })}
          </Card>
        </div>
      )}

      {selection && (
        <button
          onClick={() => {
            setPending(selection.text)
            clearSelection()
          }}
          style={{ top: selection.top - 8, left: selection.left }}
          className="no-drag fixed z-40 -translate-x-1/2 -translate-y-full rounded-lg bg-fg px-3 py-1.5 text-xs font-medium text-surface shadow-float animate-pop-in focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {strings.meeting.addToGlossary}
        </button>
      )}

      {/* Keyed on the selected word so each word opens a freshly reset form. */}
      <GlossaryModal
        key={pending ?? 'closed'}
        heard={pending}
        terms={terms}
        projectName={projectId ? projectName : undefined}
        onClose={() => setPending(null)}
        onSave={saveTerm}
      />
    </div>
  )
}

/** Prompts for the correct spelling of a word the transcriber got wrong. */
function GlossaryModal({
  heard,
  terms,
  projectName,
  onClose,
  onSave
}: {
  /** The selected text, or null when the dialog is closed. */
  heard: string | null
  terms: GlossaryTerm[]
  /** Set when the meeting is in a project: offers to keep the term to it. */
  projectName?: string
  onClose: () => void
  onSave: (canonical: string, variant: string, scoped: boolean) => Promise<void>
}): JSX.Element {
  const [variant, setVariant] = useState(heard ?? '')
  const [canonical, setCanonical] = useState('')
  // Inside a project, a misheard word is most likely that project's own
  // vocabulary — a customer's product name — so default to keeping it there.
  const [scoped, setScoped] = useState(true)
  const [saving, setSaving] = useState(false)

  const save = async (): Promise<void> => {
    if (!canonical.trim() || !variant.trim() || saving) return
    setSaving(true)
    try {
      await onSave(canonical, variant, !!projectName && scoped)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={heard !== null}
      onClose={onClose}
      title={strings.meeting.glossaryTitle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {strings.common.cancel}
          </Button>
          <Button onClick={() => void save()} disabled={!canonical.trim() || saving}>
            {strings.meeting.glossarySave}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        <p className="text-sm leading-relaxed text-fg-muted">{strings.meeting.glossaryIntro}</p>
        <Input
          label={strings.meeting.glossaryHeard}
          value={variant}
          onChange={(e) => setVariant(e.target.value)}
        />
        <Input
          label={strings.meeting.glossaryCorrect}
          hint={strings.meeting.glossaryCorrectHint}
          value={canonical}
          onChange={(e) => setCanonical(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save()
          }}
          placeholder={strings.meeting.glossaryCorrectPlaceholder}
        />
        {terms.length > 0 && (
          <Select
            label={strings.meeting.glossaryPickExisting}
            value=""
            onChange={(e) => setCanonical(e.target.value)}
          >
            <option value="">{strings.meeting.glossaryPickNew}</option>
            {terms.map((t) => (
              <option key={t.id} value={t.canonical}>
                {t.canonical}
              </option>
            ))}
          </Select>
        )}
        {projectName && (
          <Select
            label={strings.meeting.glossaryScope}
            value={scoped ? 'project' : 'all'}
            onChange={(e) => setScoped(e.target.value === 'project')}
          >
            <option value="project">{strings.meeting.glossaryScopeProject(projectName)}</option>
            <option value="all">{strings.meeting.glossaryScopeAll}</option>
          </Select>
        )}
      </div>
    </Modal>
  )
}

/**
 * Matches the default display names assigned by diarization ('Talare 1',
 * 'Talare 2', … — see src/main/diarize.ts). Voice-recognition suggestions are
 * only rendered for speakers that still carry such a default name.
 */
function isDefaultSpeakerName(name: string): boolean {
  return /^Talare \d+$/.test(name)
}

function SegmentRow({
  segment,
  query,
  speakerName,
  suggestedName,
  onRenameSpeaker,
  onDismissSuggestion,
  onPlayFrom
}: {
  segment: TranscriptSegment
  query: string
  /** Display name for the segment's speaker, when diarization ran. */
  speakerName?: string
  /** Name suggested by voice recognition, when the speaker is still unnamed. */
  suggestedName?: string
  onRenameSpeaker?: (speakerId: string, name: string) => Promise<void>
  onDismissSuggestion?: (speakerId: string) => Promise<void>
  onPlayFrom?: (sec: number) => void
}): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')

  const save = async (): Promise<void> => {
    const next = value.trim()
    setEditing(false)
    if (next && next !== speakerName && segment.speaker && onRenameSpeaker) {
      await onRenameSpeaker(segment.speaker, next)
    }
  }

  return (
    <div id={segmentDomId(segment.startSec)} className="flex gap-4 px-4 py-3">
      {onPlayFrom ? (
        <button
          type="button"
          onClick={() => onPlayFrom(segment.startSec)}
          aria-label={strings.meeting.playFrom(formatTimestamp(segment.startSec))}
          className="shrink-0 self-start pt-0.5 text-left text-xs font-medium tabular-nums text-fg-subtle w-12 rounded hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {formatTimestamp(segment.startSec)}
        </button>
      ) : (
        <span className="shrink-0 pt-0.5 text-xs font-medium tabular-nums text-fg-subtle w-12">
          {formatTimestamp(segment.startSec)}
        </span>
      )}
      <div className="flex-1 min-w-0">
        {segment.speaker && speakerName && (
          <div className="mb-0.5">
            {editing ? (
              <input
                value={value}
                autoFocus
                placeholder={strings.meeting.speakerNamePlaceholder}
                onChange={(e) => setValue(e.target.value)}
                onBlur={() => void save()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void save()
                  if (e.key === 'Escape') {
                    setValue(speakerName)
                    setEditing(false)
                  }
                }}
                className="h-6 w-44 rounded-md border border-border-strong bg-surface px-1.5 text-xs font-medium text-fg placeholder:text-fg-subtle focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring"
              />
            ) : suggestedName ? (
              <span className="inline-flex items-center gap-1">
                <button
                  onClick={() => {
                    // Same inline rename input, prefilled with the suggestion;
                    // Enter/blur confirms it as the speaker's name.
                    setValue(suggestedName)
                    setEditing(true)
                  }}
                  title={strings.meeting.speakerSuggestionHint}
                  className="text-xs font-medium text-accent underline decoration-dashed decoration-1 underline-offset-2 hover:text-accent-hover transition-colors rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {`${suggestedName}?`}
                </button>
                <button
                  onClick={() => {
                    if (segment.speaker) void onDismissSuggestion?.(segment.speaker)
                  }}
                  title={strings.meeting.speakerSuggestionDismiss}
                  aria-label={strings.meeting.speakerSuggestionDismiss}
                  className="inline-flex h-4 w-4 items-center justify-center rounded text-fg-subtle hover:text-fg-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                >
                  <IconX size={12} />
                </button>
              </span>
            ) : (
              <button
                onClick={() => {
                  setValue(speakerName)
                  setEditing(true)
                }}
                title={strings.meeting.speakerRenameHint}
                className="text-xs font-medium text-accent hover:text-accent-hover transition-colors rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {speakerName}
              </button>
            )}
          </div>
        )}
        <p className="text-[15px] leading-relaxed text-fg">
          {query.trim()
            ? highlight(segment.text, query)
            : segment.originalText
              ? markChanges(segment.originalText, segment.text)
              : segment.text}
        </p>
      </div>
    </div>
  )
}

/**
 * Mark the words the AI correction or the glossary changed, with what was
 * heard on hover, so a correction is visible rather than silent. Only runs
 * when the segment actually changed, and search highlighting takes precedence.
 */
function markChanges(heard: string, text: string): (JSX.Element | string)[] {
  return diffWords(heard, text).flatMap((part, n) => {
    const space = n > 0 ? [' '] : []
    if (part.heard === undefined) return [...space, part.text]
    return [
      ...space,
      <span
        key={n}
        title={part.heard ? strings.meeting.heardAs(part.heard) : strings.meeting.addedWords}
        className="underline decoration-dotted decoration-1 underline-offset-2 decoration-fg-subtle"
      >
        {part.text}
      </span>
    ]
  })
}

/** Highlight query matches without dangerouslySetInnerHTML. */
function highlight(text: string, query: string): JSX.Element[] | string {
  const q = query.trim()
  if (!q) return text
  const parts: JSX.Element[] = []
  const lower = text.toLowerCase()
  const lowerQ = q.toLowerCase()
  let idx = 0
  let key = 0
  let found = lower.indexOf(lowerQ, idx)
  if (found === -1) return text
  while (found !== -1) {
    if (found > idx) parts.push(<span key={key++}>{text.slice(idx, found)}</span>)
    parts.push(
      <mark key={key++} className="rounded bg-accent-soft text-accent-soft-fg px-0.5">
        {text.slice(found, found + q.length)}
      </mark>
    )
    idx = found + q.length
    found = lower.indexOf(lowerQ, idx)
  }
  if (idx < text.length) parts.push(<span key={key}>{text.slice(idx)}</span>)
  return parts
}

function TabButton({
  active,
  onClick,
  children
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}): JSX.Element {
  return (
    <button
      onClick={onClick}
      className={cn(
        'relative px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring rounded-t-md',
        active ? 'text-fg' : 'text-fg-muted hover:text-fg'
      )}
    >
      {children}
      {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" />}
    </button>
  )
}

function MeetingSkeleton(): JSX.Element {
  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <div className="skeleton h-8 w-64" />
      <div className="skeleton h-4 w-40 mt-3" />
      <div className="skeleton h-64 w-full mt-8 rounded-xl" />
    </div>
  )
}
