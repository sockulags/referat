import { ReviewText } from './ReviewText'
import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { MeetingDetail, MeetingQuestion } from '../../../shared/types'
import { useApp } from '../store'
import { strings } from '../strings'
import { Markdown } from './Markdown'
import { ErrorDetail } from './ErrorDetail'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { Textarea } from './ui/Field'
import { Spinner } from './ui/Spinner'
import { cn } from './ui/cn'
import { IconAlert, IconCheck, IconCopy, IconDocument } from './icons'

/** The question being answered, and the answer so far. */
interface Pending {
  question: string
  text: string
}

/**
 * The meeting's Fråga tab: questions about the recording and their answers,
 * oldest first, with the field to ask the next one at the bottom. Above the
 * field, the templates make a new summary the same way Ny sammanfattning does.
 */
export function QuestionsTab({
  meeting,
  onPlayFrom,
  onChanged,
  onSummaryStarted
}: {
  onPlayFrom?: (sec: number) => void
  meeting: MeetingDetail
  onChanged: () => Promise<void>
  /** A template was chosen; its summary is on its way. */
  onSummaryStarted: () => Promise<void>
}): JSX.Element {
  const toast = useApp((s) => s.toast)
  const templates = useApp((s) => s.settings?.summary.templates ?? [])
  const [questions, setQuestions] = useState<MeetingQuestion[]>([])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const meetingId = meeting.id
  const generating = meeting.status === 'summarizing'

  useEffect(() => {
    let live = true
    window.api
      .listQuestions(meetingId)
      .then((list) => live && setQuestions(list))
      .catch(() => live && toast(strings.meeting.questionsLoadFailed, 'error'))
    return () => {
      live = false
    }
  }, [meetingId, toast])

  useEffect(
    () =>
      window.api.onQuestionProgress((e) => {
        if (e.meetingId !== meetingId) return
        setPending((p) => (p ? { ...p, text: e.text } : p))
      }),
    [meetingId]
  )

  // Bring a new question, and later its answer, into view; not every streamed word.
  const asking = pending !== null
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [questions.length, asking])

  const ask = async (): Promise<void> => {
    const question = draft.trim()
    if (!question || pending) return
    setError(null)
    setPending({ question, text: '' })
    setDraft('')
    try {
      const result = await window.api.askQuestion(meetingId, question)
      if (result.ok) {
        setQuestions((list) => [...list, result.question])
      } else {
        setError({ message: result.message, detail: result.detail })
        setDraft(question)
      }
    } catch {
      setError({ message: strings.meeting.questionFailed })
      setDraft(question)
    } finally {
      setPending(null)
    }
  }

  const startSummary = async (templateId: string): Promise<void> => {
    try {
      await window.api.generateSummary(meetingId, templateId, '')
    } catch {
      toast(strings.meeting.questionSummaryFailed, 'error')
      return
    }
    await onSummaryStarted()
  }

  const markSaved = async (marked: MeetingQuestion): Promise<void> => {
    setQuestions((list) => list.map((q) => (q.id === marked.id ? marked : q)))
    await onChanged()
  }

  return (
    <div className="animate-fade-in flex flex-col gap-6 py-4">
      {questions.length === 0 && !pending && (
        <p className="mx-auto max-w-md py-6 text-center text-sm text-fg-muted leading-relaxed">
          {strings.meeting.questionsEmpty}
        </p>
      )}

      {(questions.length > 0 || pending) && (
        <ol className="flex flex-col gap-6" aria-label={strings.meeting.questionsList}>
          {questions.map((q) => (
            <QuestionItem
              key={q.id}
              meeting={meeting}
              onPlayFrom={onPlayFrom}
              item={q}
              // Saved, unless that summary has been deleted since.
              saved={!!q.savedAs && meeting.summaries.some((s) => s.id === q.savedAs)}
              onSaved={markSaved}
            />
          ))}
          {pending && (
            <li className="flex flex-col gap-2" aria-busy="true">
              <QuestionText text={pending.question} />
              <Card className="px-6 py-5">
                {pending.text ? (
                  <div className="text-[15px]" data-testid="question-streaming">
                    <Markdown source={pending.text} />
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-2 text-sm text-fg-muted">
                    <Spinner size={14} />
                    {strings.meeting.questionThinking}
                  </span>
                )}
              </Card>
            </li>
          )}
        </ol>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-1 rounded-xl border border-border bg-surface-2 px-4 py-3 text-sm"
        >
          <span className="inline-flex items-center gap-2 font-medium text-fg">
            <IconAlert size={16} />
            {error.message}
          </span>
          {error.detail && error.detail !== error.message && <ErrorDetail detail={error.detail} />}
        </div>
      )}

      <div ref={end} className="flex flex-col gap-3">
        {templates.length > 0 && (
          <div
            role="group"
            aria-label={strings.meeting.questionTemplatesLabel}
            className="flex flex-wrap items-center gap-2"
          >
            <span aria-hidden="true" className="text-sm text-fg-muted">
              {strings.meeting.questionTemplates}
            </span>
            {templates.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void startSummary(t.id)}
                disabled={generating}
                className={cn(
                  'h-8 max-w-[16rem] truncate rounded-full bg-surface-2 px-3.5 text-sm font-medium text-fg-muted',
                  'transition-colors hover:text-fg disabled:opacity-50 disabled:pointer-events-none',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
                )}
              >
                {t.name}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void ask()
          }}
        >
          <Textarea
            aria-label={strings.meeting.questionLabel}
            placeholder={strings.meeting.questionPlaceholder}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter asks; Shift+Enter is a new line.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void ask()
              }
            }}
            rows={2}
            className="min-h-0 flex-1 resize-none"
          />
          <Button type="submit" variant="primary" disabled={!draft.trim() || asking}>
            {strings.meeting.questionAsk}
          </Button>
        </form>
      </div>
    </div>
  )
}

function QuestionText({ text }: { text: string }): JSX.Element {
  return (
    <p className="self-end max-w-[85%] rounded-xl bg-surface-2 px-4 py-2.5 text-sm text-fg">
      {text}
    </p>
  )
}

function QuestionItem({
  meeting,
  onPlayFrom,
  item,
  saved,
  onSaved
}: {
  meeting: MeetingDetail
  onPlayFrom?: (sec: number) => void
  item: MeetingQuestion
  saved: boolean
  onSaved: (marked: MeetingQuestion) => Promise<void>
}): JSX.Element {
  const toast = useApp((s) => s.toast)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(item.answer)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      const marked = await window.api.saveAnswerAsSummary(meeting.id, item.id)
      toast(strings.meeting.questionSaved)
      await onSaved(marked)
    } catch {
      toast(strings.meeting.questionSaveFailed, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="flex flex-col gap-2">
      <QuestionText text={item.question} />
      <Card className="px-6 py-5">
        <div className="text-[15px]" data-testid="question-answer">
          <ReviewText
            source={item.answer}
            meeting={meeting}
            evidence={item.evidence}
            edited={item.edited}
            onPlayFrom={onPlayFrom}
          />
        </div>
      </Card>
      <div className="flex flex-wrap gap-2">
        <Button
          variant={copied ? 'primary' : 'ghost'}
          size="sm"
          onClick={() => void copy()}
          iconLeft={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
        >
          {copied ? strings.meeting.copied : strings.meeting.copy}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void save()}
          disabled={saved || saving}
          iconLeft={saved ? <IconCheck size={16} /> : <IconDocument size={16} />}
        >
          {saved ? strings.meeting.questionSavedShort : strings.meeting.questionSaveAsSummary}
        </Button>
      </div>
    </li>
  )
}
