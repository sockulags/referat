import { useRef, useState, type JSX } from 'react'
import {
  asMarkdown,
  firstLine,
  reanchor,
  keepsLocks,
  mergeSections,
  moveSection,
  splitSection,
  type MinutesVersion,
  type Section,
  type Proposal,
  type MinutesEdit
} from '../../../shared/minutes'
import type { MeetingDetail, SummarySettings } from '../../../shared/types'
import { useApp } from '../store'
import { strings } from '../strings'
import type { RecordingNote } from '../../../shared/recordingNotes'
import { InsertNote } from './RecordingNotes'
import { ClaimDetails } from './ReviewText'
import { Button } from './ui/Button'
import { Input, Select, Textarea } from './ui/Field'
import { Modal } from './ui/Modal'

const copy = strings.minutes
const small = { variant: 'secondary', size: 'sm' } as const

interface Draft extends MinutesEdit {
  index: number
}

function draftFor(version: MinutesVersion, index = 0): Draft {
  return { base: version.id, sections: version.sections, index }
}

function providerName(config?: SummarySettings): string {
  if (config?.backend === 'codex') return 'Codex'
  if (config?.backend === 'claude') return 'Claude'
  if (config?.baseUrl && URL.canParse(config.baseUrl)) return new URL(config.baseUrl).host
  return config?.model || 'AI'
}

/** Compare the exact strings, including punctuation and whitespace. */
function Comparison({ before, after }: { before: string; after?: string }): JSX.Element {
  let start = 0,
    end = 0
  if (after !== undefined) {
    const limit = Math.min(before.length, after.length)
    while (start < limit && before[start] === after[start]) start++
    while (end < limit - start && before[before.length - 1 - end] === after[after.length - 1 - end])
      end++
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {[before, after].map((text, i) => {
        if (text === undefined) return null
        const changed = text.slice(start, text.length - end)
        return (
          <div key={i} className={after === undefined ? 'sm:col-span-2' : ''}>
            <h3 className="mb-1 font-medium">{i ? copy.after : copy.before}</h3>
            <div className="whitespace-pre-wrap break-words rounded-xl bg-surface-2 p-3 leading-relaxed">
              {text.slice(0, start)}
              {after === undefined ? (
                changed
              ) : i ? (
                <ins className="bg-accent/15">{changed}</ins>
              ) : (
                <del className="bg-danger/10">{changed}</del>
              )}
              {text.slice(text.length - end)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function SectionSources({
  origin,
  draft,
  meeting,
  onPlayFrom
}: {
  origin: MinutesVersion
  draft: Draft
  meeting: MeetingDetail
  onPlayFrom?: (sec: number) => void
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const { sections, index } = draft
  const evidence = origin.evidence
  const claims =
    open && evidence ? reanchor(asMarkdown(origin.sections), evidence, asMarkdown(sections)) : []
  const start = firstLine(sections, index)
  const rows = sections[index].text.split('\n')
  const visible = claims.filter((c) => c.line >= start && c.line < start + rows.length)
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-fg-muted">{strings.evidence.show}</summary>
      {open && (
        <div className="mt-2 space-y-3">
          <p className="text-xs text-fg-muted">
            {visible.length ? strings.evidence.note : strings.evidence.noSource}
          </p>
          {visible.map((claim) => (
            <div key={claim.line} className="break-words">
              <p>{rows[claim.line - start]}</p>
              <ClaimDetails
                claim={claim}
                evidence={evidence}
                meeting={meeting}
                onPlayFrom={onPlayFrom}
              />
            </div>
          ))}
        </div>
      )}
    </details>
  )
}

export function MinutesEditor({
  notes,
  onPlayFrom,
  onPause,
  meeting,
  summaryId,
  initial,
  onClose,
  onChanged
}: {
  notes: RecordingNote[]
  onPause?: () => void
  onPlayFrom?: (sec: number) => void
  meeting: MeetingDetail
  summaryId: string
  initial: MinutesVersion[]
  onClose: () => void
  onChanged: () => Promise<void>
}): JSX.Element {
  const [versions, setVersions] = useState(initial)
  const [draft, setDraft] = useState(() => draftFor(initial[0]))
  const [undo, setUndo] = useState<Draft[]>([])
  const [mode, setMode] = useState<'edit' | 'history' | 'rewrite' | 'discard'>('edit')
  const [historyIndex, setHistoryIndex] = useState(1)
  const [range, setRange] = useState({ start: 0, end: 0 })
  const [instruction, setInstruction] = useState('')
  const [proposal, setProposal] = useState<Proposal>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const settings = useApp((s) => s.settings?.summary)
  const area = useRef<HTMLTextAreaElement>(null)
  const { sections, index } = draft
  const current = versions[0]
  const older = versions[historyIndex]
  const section = sections[index]
  const unlocking = !section.locked && current.sections.some((s) => s.locked && s.id === section.id)
  const locked = section.locked || unlocking
  const dirty = sections !== current.sections
  const selected = section.text.slice(range.start, range.end)
  const change = (next: Section[], to = index, extra: Partial<MinutesEdit> = {}): void => {
    setError('')
    setUndo([...undo.slice(-99), draft])
    setDraft({ ...draft, ...extra, index: to, sections: next })
  }
  const patch = (fields: Partial<Section>): void =>
    change(sections.map((s, i) => (i === index ? { ...s, ...fields } : s)))
  const back = (): void => {
    setMode('edit')
    setError('')
  }
  const close = (): void => {
    if (busy && mode === 'rewrite') {
      onClose()
      return
    }
    if (busy) return
    if (mode !== 'edit') back()
    else if (dirty) setMode('discard')
    else onClose()
  }
  const split = (): void => {
    const next = splitSection(
      sections,
      index,
      area.current?.selectionStart ?? 0,
      crypto.randomUUID()
    )
    if (next === sections) setError(copy.splitHint)
    else change(next, index + 1)
  }
  const save = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const saved = await window.api.saveMinutes(meeting.id, summaryId, {
        base: draft.base,
        sections,
        proposal: draft.proposal,
        quoteIds: draft.quoteIds,
        restore: draft.restore
      })
      setVersions([saved, ...versions.slice(0, 20)])
      setUndo([])
      setDraft(draftFor(saved, index))
      await onChanged()
    } catch {
      setError(copy.saveError)
    } finally {
      setBusy(false)
    }
  }
  const prepare = (): void => {
    const start = area.current?.selectionStart ?? 0
    const end = area.current?.selectionEnd ?? 0
    setRange(end > start ? { start, end } : { start: 0, end: section.text.trimEnd().length })
    setInstruction('')
    setProposal(undefined)
    setError('')
    setMode('rewrite')
  }
  const rewrite = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      setProposal(
        await window.api.rewriteMinutes(meeting.id, summaryId, {
          base: draft.base,
          sectionId: section.id,
          ...range,
          instruction
        })
      )
    } catch {
      setError(copy.rewriteError)
    } finally {
      setBusy(false)
    }
  }
  const apply = (): void => {
    if (!proposal) return
    const text = section.text.slice(0, range.start) + proposal.text + section.text.slice(range.end)
    change(
      sections.map((s, i) => (i === index ? { ...s, text } : s)),
      index,
      { proposal: proposal.id }
    )
    back()
  }
  const footer =
    mode === 'edit' ? (
      <>
        <span role="status" className="mr-auto text-xs text-fg-muted">
          {dirty ? copy.unsaved : strings.common.saved}
        </span>
        <Button
          {...small}
          disabled={busy || !undo.length}
          onClick={() => {
            setDraft(undo[undo.length - 1])
            setUndo(undo.slice(0, -1))
            setError('')
          }}
        >
          {copy.undo}
        </Button>
        <Button
          {...small}
          disabled={busy || dirty || !older}
          onClick={() => {
            setHistoryIndex(1)
            setMode('history')
          }}
        >
          {copy.history}
        </Button>
        {dirty ? (
          <Button size="sm" loading={busy} disabled={!asMarkdown(sections).trim()} onClick={save}>
            {strings.common.save}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={onClose}>
            {copy.done}
          </Button>
        )}
      </>
    ) : mode === 'discard' ? (
      <>
        <Button {...small} onClick={back}>
          {copy.keep}
        </Button>
        <Button variant="danger" size="sm" onClick={onClose}>
          {copy.discard}
        </Button>
      </>
    ) : (
      <>
        <Button {...small} onClick={close}>
          {busy ? strings.common.close : strings.common.cancel}
        </Button>
        {mode === 'history' ? (
          <Button
            size="sm"
            disabled={!keepsLocks(current.sections, older.sections)}
            onClick={() => {
              change(older.sections, 0, { restore: older.id })
              back()
            }}
          >
            {copy.restore}
          </Button>
        ) : proposal ? (
          <Button size="sm" onClick={apply}>
            {copy.apply}
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!instruction.trim() || !selected.trim()}
            loading={busy}
            onClick={rewrite}
          >
            {copy.suggest}
          </Button>
        )}
      </>
    )
  return (
    <Modal
      open
      onClose={close}
      title={mode === 'rewrite' ? copy.rewrite : mode === 'history' ? copy.history : copy.title}
      widthClass="max-w-3xl"
      footer={
        <>
          {onPause && (
            <Button {...small} onClick={onPause}>
              {strings.meeting.audioPause}
            </Button>
          )}
          {footer}
        </>
      }
    >
      <div key={mode} className="max-h-[65vh] overflow-y-auto p-1 space-y-3 text-sm text-fg">
        {mode === 'edit' && (
          <fieldset disabled={busy} className="space-y-3 min-w-0">
            <Select
              aria-label={copy.section}
              value={index}
              onChange={(e) => {
                setDraft({ ...draft, index: Number(e.target.value) })
                setError('')
              }}
            >
              {sections.map((s, i) => (
                <option key={s.id} value={i}>
                  {i + 1}.{' '}
                  {s.text
                    .trim()
                    .split('\n')[0]
                    .replace(/^#+\s*/, '')
                    .slice(0, 78)}
                  {s.locked ? ' · ' + copy.locked : ''}
                </option>
              ))}
            </Select>
            <div className="flex flex-wrap gap-1">
              <Button
                {...small}
                disabled={!index}
                onClick={() => change(moveSection(sections, index, index - 1), index - 1)}
              >
                {copy.up}
              </Button>
              <Button
                {...small}
                disabled={!sections[index + 1]}
                onClick={() => change(moveSection(sections, index, index + 1), index + 1)}
              >
                {copy.down}
              </Button>
              <Button {...small} disabled={locked} onClick={split}>
                {copy.split}
              </Button>
              <Button
                {...small}
                disabled={
                  locked ||
                  !sections[index + 1] ||
                  sections[index + 1].locked ||
                  current.sections.some((s) => s.locked && s.id === sections[index + 1]?.id)
                }
                onClick={() => change(mergeSections(sections, index))}
              >
                {copy.merge}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => patch({ locked: !section.locked })}>
                {section.locked ? copy.unlock : copy.lock}
              </Button>
            </div>
            <Textarea
              key={section.id}
              ref={area}
              aria-label={copy.text}
              rows={5}
              readOnly={locked}
              value={section.text}
              maxLength={500000}
              onChange={(e) => patch({ text: e.target.value })}
            />
            {unlocking && <p className="text-xs text-fg-muted">{copy.unlockHint}</p>}
            {!locked && !!meeting.transcript?.segments.length && (
              <div className="flex items-center gap-3">
                <Button {...small} disabled={dirty || !section.text.trim()} onClick={prepare}>
                  {copy.rewrite}
                </Button>
                <p className="text-xs text-fg-muted">{dirty ? copy.saveFirst : copy.markHint}</p>
              </div>
            )}
            {!locked && (
              <InsertNote
                key={'insert-' + section.id}
                notes={notes}
                meeting={meeting}
                onInsert={(line, segmentId) => {
                  const text = section.text + (section.text.endsWith('\n') ? '\n' : '\n\n') + line
                  change(
                    sections.map((s, i) => (i === index ? { ...s, text } : s)),
                    index,
                    segmentId ? { quoteIds: [...(draft.quoteIds ?? []), segmentId] } : {}
                  )
                }}
              />
            )}
            <details key={'comment-' + section.id} open={!!section.comment}>
              <summary className="cursor-pointer text-fg-muted">{copy.comment}</summary>
              <Textarea
                aria-label={copy.comment}
                rows={2}
                className="mt-2 min-h-16"
                hint={copy.privacy}
                value={section.comment}
                maxLength={10000}
                onChange={(e) => patch({ comment: e.target.value })}
              />
            </details>
            <SectionSources
              key={'source-' + section.id}
              meeting={meeting}
              onPlayFrom={onPlayFrom}
              draft={draft}
              origin={versions.find((v) => v.id === draft.restore) ?? current}
            />
          </fieldset>
        )}
        {mode === 'history' && (
          <>
            <Select
              label={copy.version}
              value={historyIndex}
              onChange={(e) => setHistoryIndex(Number(e.target.value))}
            >
              {versions.slice(1).map((v, i) => (
                <option key={v.id} value={i + 1}>
                  {versions.length - 1 - i} · {new Date(v.savedAt).toLocaleString('sv-SE')}
                </option>
              ))}
            </Select>
            <p className="text-fg-muted">
              {keepsLocks(current.sections, older.sections) ? copy.restoreHint : copy.restoreLocked}
            </p>
            {older.sections.map((s) => (
              <div
                key={s.id}
                className="whitespace-pre-wrap break-words rounded-xl bg-surface-2 p-3"
              >
                {s.locked && <p className="text-xs text-fg-muted">{copy.locked}</p>}
                {s.text}
                {s.comment && (
                  <p className="mt-2 text-fg-muted">
                    {copy.comment} · {s.comment}
                  </p>
                )}
              </div>
            ))}
          </>
        )}
        {mode === 'rewrite' && (
          <>
            {!proposal && (
              <>
                <Input
                  label={copy.instruction}
                  maxLength={2000}
                  disabled={busy}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                />
                <p className="text-fg-muted">{copy.send(providerName(settings))}</p>
              </>
            )}
            <Comparison before={selected} after={proposal?.text} />
          </>
        )}
        {mode === 'discard' && <p>{copy.discardHint}</p>}
      </div>
      {error && (
        <p role="alert" className="pt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </Modal>
  )
}
