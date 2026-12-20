import { useState, type JSX } from 'react'
import { playable, resolveClaim, type Claim, type Evidence } from '../../../shared/evidence'
import type { MeetingDetail, TranscriptSegment } from '../../../shared/types'
import { formatTimestamp } from '../format'
import { strings } from '../strings'
import { Markdown } from './Markdown'
import { IconPlay, IconWave } from './icons'

const copy = strings.evidence

interface Props {
  meeting: MeetingDetail
  evidence?: Evidence
  edited?: boolean
  onPlayFrom?: (sec: number) => void
}

function Excerpt({
  meeting,
  segment,
  onPlayFrom
}: Props & { segment: TranscriptSegment }): JSX.Element {
  const [unavailable, setUnavailable] = useState(false)
  const speaker =
    segment.speaker && (meeting.transcript?.speakers?.[segment.speaker] || segment.speaker)
  const time = formatTimestamp(segment.startSec)
  const play = async (): Promise<void> => {
    // The file could have been removed since the user opened the meeting.
    const current = await window.api.getMeeting(meeting.id).catch(() => null)
    if (
      !current ||
      current.transcriptRevision !== meeting.transcriptRevision ||
      !playable(current, segment)
    ) {
      setUnavailable(true)
      return
    }
    onPlayFrom?.(segment.startSec)
  }
  return (
    <div className="border-l-2 border-accent pl-4">
      <div className="flex flex-wrap gap-x-3 items-center text-xs text-fg-muted">
        <strong>{speaker || copy.unknown}</strong>
        {!unavailable && onPlayFrom && playable(meeting, segment) ? (
          <button
            type="button"
            className="inline-flex items-center gap-1 py-1 font-medium text-accent hover:underline"
            onClick={() => void play()}
          >
            <IconPlay size={14} />
            {strings.meeting.playFrom(time)}
          </button>
        ) : (
          <span>
            {segment.timed && Number.isFinite(segment.startSec) && segment.startSec >= 0
              ? time + ' · '
              : ''}
            {!meeting.audioSegments ? copy.noAudio : copy.unavailable}
          </span>
        )}
      </div>
      <blockquote className="mt-1 text-sm leading-relaxed text-fg">{segment.text}</blockquote>
      {segment.originalText && segment.originalText !== segment.text && (
        <p className="mt-1 text-xs text-fg-muted">
          {copy.original} {segment.originalText}
        </p>
      )}
    </div>
  )
}

export function ClaimDetails({
  meeting,
  evidence,
  edited,
  onPlayFrom,
  claim
}: Props & { claim?: Claim }): JSX.Element {
  if (!claim || !evidence) return <span className="text-xs text-fg-muted">{copy.noSource}</span>
  const { excerpts, missing, stale } = resolveClaim(meeting, evidence, claim)
  const label = [
    claim.kind,
    claim.form,
    edited && copy.edited,
    stale && copy.stale,
    claim.concern,
    excerpts.length && copy.count(excerpts.length),
    (missing || !excerpts.length) && copy.noSource
  ]
    .filter(Boolean)
    .join(' · ')
  if (!excerpts.length)
    return <p className="text-xs text-fg-muted first-letter:uppercase">{label}</p>
  return (
    <details className="text-sm">
      <summary className="cursor-pointer py-1 text-xs font-medium text-accent hover:underline first-letter:uppercase">
        {label}
      </summary>
      <div className="mt-2 mb-3 rounded-xl bg-surface-2 p-4 space-y-4">
        {(edited || stale) && <p className="text-xs text-fg-muted">{copy.compare}</p>}
        {excerpts.map((segment) => (
          <Excerpt
            key={segment.id}
            meeting={meeting}
            segment={segment}
            onPlayFrom={stale ? undefined : onPlayFrom}
          />
        ))}
      </div>
    </details>
  )
}

/** Keep the normal Markdown reader and exports free of review annotations. */
export function ReviewText({ source, ...props }: Props & { source: string }): JSX.Element {
  const [review, setReview] = useState(false)
  const { meeting, evidence, edited } = props
  if (!evidence?.claims.length || edited)
    return (
      <>
        <p className="text-xs text-fg-muted mb-3">{edited ? copy.changed : copy.legacy}</p>
        <Markdown source={source} />
      </>
    )
  const stale =
    evidence.revision !== meeting.transcriptRevision || evidence.meetingId !== meeting.id
  const concerns = evidence.claims.some((c) => c.concern || c.invalid || !c.segmentIds.length)
  const claims = new Map(evidence.claims.map((c) => [c.line, c]))
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 mb-4 text-xs text-fg-muted">
        <button
          type="button"
          aria-expanded={review}
          onClick={() => setReview(!review)}
          className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline py-1"
        >
          <IconWave size={16} />
          {review ? copy.hide : copy.show}
        </button>
        {stale ? copy.stale : concerns ? copy.check : null}
      </div>
      {review ? (
        <div>
          <p className="text-sm text-fg-muted leading-relaxed mb-4">{copy.note}</p>
          {source.split(/\r?\n/).map(
            (text, i) =>
              text.trim() && (
                <div key={i} className="mb-3">
                  <Markdown source={text} />
                  {claims.has(i) && <ClaimDetails {...props} claim={claims.get(i)} />}
                </div>
              )
          )}
        </div>
      ) : (
        <Markdown source={source} />
      )}
    </>
  )
}
