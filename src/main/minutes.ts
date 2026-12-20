import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  asMarkdown,
  firstLine,
  keepsLocks,
  reanchor,
  sectionsFrom,
  type MinutesVersion,
  type MinutesEdit,
  type RewriteRequest,
  type Proposal
} from '../shared/minutes'
import type { MeetingSummary } from '../shared/types'
import type { Evidence } from '../shared/evidence'
import { listRecordingNotes } from './recordingNotes'
import {
  checked,
  linkClaim,
  evidenceFor,
  numberedTranscript,
  readClaims,
  revision,
  SOURCE_INSTRUCTIONS
} from './evidence'
import { listSummaries, minutesPath, readTranscript, writeMinutes } from './storage'
import { getSummaryConfig } from './settings'
import { askSummaryProvider } from './providers/summary'
import { UserFacingError } from './providers/shared'

const sectionsSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(100),
      text: z.string().max(500000),
      locked: z.boolean(),
      comment: z.string().max(10000)
    })
  )
  .min(1)
  .max(1000)
  .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length)

function findSummary(id: string, summaryId: string): MeetingSummary {
  const summary = listSummaries(id).find((s) => s.id === summaryId)
  if (!summary) throw new UserFacingError('Sammanfattningen finns inte längre.')
  return summary
}

/** A revision for an unedited, possibly legacy, file requires no disk write. */
function versions(id: string, summary: MeetingSummary): MinutesVersion[] {
  const history: MinutesVersion[] = []
  if (summary.manual) {
    // Refuse to discard unknown/corrupt versions, including their locks.
    const raw: unknown = JSON.parse(readFileSync(minutesPath(id, summary.id), 'utf8'))
    if (!Array.isArray(raw) || !raw.length)
      throw new UserFacingError('Versionshistoriken kunde inte läsas.')
    for (const entry of raw) {
      const sections = sectionsSchema.parse(entry.sections)
      const version = checked<MinutesVersion & { edited?: boolean }>(
        {
          id: z.string().parse(entry.id),
          savedAt: z.string().parse(entry.savedAt),
          sections,
          evidence: entry.evidence as Evidence | undefined
        },
        asMarkdown(sections)
      )
      history.push(version.edited ? { ...version, evidence: undefined } : version)
    }
    if (asMarkdown(history[0].sections) === summary.markdown) return history
  }
  // An external edit or interrupted save: keep both versions available.
  const key = createHash('sha256')
    .update(JSON.stringify([id, summary.id, summary.markdown, history[0]?.id]))
    .digest('hex')
  return [
    {
      id: key,
      savedAt: summary.createdAt,
      sections: sectionsFrom(summary.markdown),
      evidence: summary.edited ? undefined : summary.evidence
    },
    ...history
  ]
}

export function openMinutes(id: string, summaryId: string): MinutesVersion[] {
  return versions(id, findSummary(id, summaryId))
}

function assertVersion(current: MinutesVersion, base: string): void {
  if (current.id !== base) throw new UserFacingError('Texten har ändrats. Öppna redigeraren igen.')
}

// Only main can attach new references. Keep at most the latest proposal,
// bound to the exact saved version and selected text. No private comments.
interface Pending extends Proposal {
  base: string
  sectionId: string
  evidence: Evidence
  replacement: string
  start: number
}
let pending: Pending | undefined

export async function rewriteMinutes(
  id: string,
  summaryId: string,
  request: RewriteRequest
): Promise<Proposal> {
  const [current] = openMinutes(id, summaryId)
  assertVersion(current, request.base)
  const { start, end, instruction } = request
  const section = current.sections.find((s) => s.id === request.sectionId)
  const transcript = readTranscript(id)
  if (
    !section ||
    section.locked ||
    !transcript?.segments.length ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start >= end ||
    end > section.text.length ||
    typeof instruction !== 'string' ||
    !instruction.trim() ||
    instruction.length > 2000
  )
    throw new UserFacingError('Kontrollera markeringen och instruktionen.')
  const prompt = [
    'Skriv om endast det markerade stycket i ett mötesprotokoll. Svara med ersättningstexten i Markdown utan inledning. Behåll språk och rubriknivå.',
    SOURCE_INSTRUCTIONS,
    'Instruktion: ' + instruction,
    'Markerad text:\n' + section.text.slice(start, end),
    'Transkript:\n' + numberedTranscript(transcript)
  ].join('\n\n')
  const answer = await askSummaryProvider(prompt, getSummaryConfig(), 300000)
  const { markdown: text, evidence } = readClaims(id, transcript, answer.trim())
  if (!text.trim()) throw new UserFacingError('Modellen gav ett tomt förslag.')
  assertVersion(openMinutes(id, summaryId)[0], current.id)
  const latest = readTranscript(id)
  if (!latest || revision(latest) !== evidence.revision)
    throw new UserFacingError('Transkriptet har ändrats.')
  const proposal = { id: randomUUID(), text }
  pending = {
    ...proposal,
    base: current.id,
    sectionId: section.id,
    evidence,
    start,
    replacement: section.text.slice(0, start) + text + section.text.slice(end)
  }
  return proposal
}

export function saveMinutes(id: string, summaryId: string, edit: MinutesEdit): MinutesVersion {
  const summary = findSummary(id, summaryId)
  const history = versions(id, summary)
  const current = history[0]
  assertVersion(current, edit.base)
  const origin = edit.restore ? history.find((v) => v.id === edit.restore) : current
  if (!origin) throw new UserFacingError('Versionen finns inte längre.')
  const sections = sectionsSchema.parse(edit.sections)
  const markdown = asMarkdown(sections)
  if (!markdown.trim() || !keepsLocks(current.sections, sections))
    throw new UserFacingError('Kontrollera texten och låsta avsnitt.')
  const original = origin.evidence
  let claims = original ? reanchor(asMarkdown(origin.sections), original, markdown) : []
  const proposal = pending?.id === edit.proposal ? pending : undefined
  let sourceVersion = original?.revision
  if (
    proposal &&
    proposal.evidence.meetingId === id &&
    proposal.base === current.id &&
    sections.some((s) => s.id === proposal.sectionId && s.text === proposal.replacement) &&
    (!sourceVersion || sourceVersion === proposal.evidence.revision)
  ) {
    sourceVersion = proposal.evidence.revision
    // A replacement may start or end inside a sentence. Only whole
    // output lines at the exact insertion point can carry new references.
    const offset =
      firstLine(
        sections,
        sections.findIndex((s) => s.id === proposal.sectionId)
      ) +
      proposal.replacement.slice(0, proposal.start).split('\n').length -
      1
    const lines = markdown.split('\n')
    const offered = proposal.text.split('\n')
    const byLine = new Map(claims.map((c) => [c.line, c]))
    for (const claim of proposal.evidence.claims) {
      const line = claim.line + offset
      if (lines[line] === offered[claim.line]) byLine.set(line, { ...claim, line })
    }
    claims = Array.from(byLine.values()).sort((a, b) => a.line - b.line)
  }
  // Private note text is a manual edit. Only a separate, deliberately
  // inserted quote may acquire a source. Verify the current selection on
  // disk and require a unique new line with exactly that transcript text.
  if (Array.isArray(edit.quoteIds) && edit.quoteIds.length) {
    const transcript = readTranscript(id)
    const stamp = transcript && revision(transcript)
    if (transcript && stamp && (!sourceVersion || sourceVersion === stamp)) {
      const selected = new Set(
        listRecordingNotes(id)
          .filter((n) => n.excerpt?.revision === stamp)
          .map((n) => n.excerpt?.segmentId)
      )
      const requested = new Set(edit.quoteIds)
      const lines = markdown.split('\n')
      const previous = new Set(asMarkdown(origin.sections).split('\n'))
      const byLine = new Map(claims.map((c) => [c.line, c]))
      transcript.segments.forEach((s, i) => {
        if (!s.id || !requested.has(s.id) || !selected.has(s.id)) return
        const quote = '> ' + s.text
        const line = lines.indexOf(quote)
        if (line < 0 || line !== lines.lastIndexOf(quote) || previous.has(quote)) return
        byLine.set(line, linkClaim(transcript, quote, [i + 1], line, 'uppgift', 'citat'))
        sourceVersion = stamp
      })
      claims = Array.from(byLine.values()).sort((a, b) => a.line - b.line)
    }
  }
  const next: MinutesVersion = {
    id: randomUUID(),
    savedAt: new Date().toISOString(),
    sections,
    evidence: sourceVersion ? evidenceFor(id, sourceVersion, markdown, claims) : undefined
  }
  writeMinutes(id, summary, [next, ...history.slice(0, 20)])
  if (pending?.base === current.id) pending = undefined
  return next
}
