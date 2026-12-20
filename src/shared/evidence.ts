import type { MeetingDetail, TranscriptSegment } from './types'

export const claimKinds = [
  'beslut',
  'förslag',
  'avslag',
  'preliminärt',
  'åtagande',
  'uppgift'
] as const
export type ClaimKind = (typeof claimKinds)[number]

/** One assertion in the clean Markdown, or the fields of one action together. */
export interface Claim {
  line: number
  kind: ClaimKind
  form: 'referat' | 'citat' | 'slutsats'
  concern?: 'motstridigt' | 'osäkert'
  segmentIds: string[]
  invalid: number
}

export interface Evidence {
  meetingId: string
  revision: string
  claims: Claim[]
  /** Hash of the clean generated text, independent of the transcript. */
  target: string
}

export interface Review {
  excerpts: TranscriptSegment[]
  missing: number
  stale: boolean
}

/** A matching address says nothing about whether the statement is true. */
export function resolveClaim(meeting: MeetingDetail, evidence: Evidence, claim: Claim): Review {
  const local = evidence.meetingId === meeting.id
  const ids = new Set(claim.segmentIds)
  const excerpts = local
    ? (meeting.transcript?.segments ?? []).filter((s) => s.id && ids.has(s.id))
    : []
  return {
    excerpts,
    missing: claim.invalid + ids.size - excerpts.length,
    stale: !local || !meeting.transcriptRevision || evidence.revision !== meeting.transcriptRevision
  }
}

/** Never use a guessed file boundary, model timestamp or fallback text time. */
export function playable(meeting: MeetingDetail, segment: TranscriptSegment): boolean {
  const { startSec, endSec } = segment
  const starts = meeting.transcript?.segmentStartsSec
  return (
    !!segment.timed &&
    Number.isFinite(startSec) &&
    startSec >= 0 &&
    Number.isFinite(endSec) &&
    endSec > startSec &&
    startSec < meeting.durationSec &&
    meeting.audioSegments > 0 &&
    !!starts &&
    starts.length === meeting.audioSegments &&
    starts[0] === 0 &&
    starts.every((n, i) => Number.isFinite(n) && (!i || n > starts[i - 1]))
  )
}
