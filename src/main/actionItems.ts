// Action items as data: what someone took on during the meeting, with owner,
// due date and where in the recording it was agreed. Taken from the
// transcript by the summary model, once; afterwards they belong to the user,
// who edits them and hands them off to other tools. referat does not track
// them, so there is no status.

import { actionTarget, evidenceFor, linkClaim, numberedTranscript, revision } from './evidence'
import { randomUUID } from 'crypto'
import type { ActionItem, Transcript } from '../shared/types'
import { readActionItems, readMeta, readTranscript, writeActionItems } from './storage'
import { getSummaryConfig } from './settings'
import { glossaryPromptBlock, termsForProject } from './glossary'
import { summarize } from './providers/summary'
import { UserFacingError } from './providers/shared'

/** More than this is a model listing every sentence, not a meeting's action items. */
const MAX_ITEMS = 50
const MAX_TEXT = 500
const MAX_OWNER = 80

export const ACTION_ITEMS_PROMPT = `Ta fram mötets actionpunkter ur transkriptet nedan: sådant som någon åtog sig eller fick i uppdrag att göra efter mötet. Ta inte med beslut, information eller sådant som redan är gjort.

Svara endast med en JSON-lista, utan annan text. Varje punkt är ett objekt med fälten:
- "text": vad som ska göras, kort, t.ex. "Skicka kravlistan till Webbyrån".
- "owner": namnet på den som ska göra det, så som det står i transkriptet. Tom sträng om det inte framgår.
- "due": senaste datum som ÅÅÅÅ-MM-DD om ett datum nämns. Räkna om relativa datum ("på fredag", "nästa vecka") utifrån att mötet hölls {{mötesdatum}}. Tom sträng om inget datum nämns.
- "sources": lista med radnummer från transkriptet som stöder uppgift, ansvarig och datum, inklusive eventuella rättelser. Exempel [2,3].
- "concern": "motstridigt" vid konflikt, "osäkert" om underlag saknas, annars tom sträng. Gissa inte ansvarig eller datum. Förslag och avslag är inga åtaganden.

Finns inga actionpunkter, svara [].

{{ordlista}}

Transkript:
{{transcript}}`

/** "fredag 10 oktober 2026 (2026-10-10)", the meeting day the model counts from. */
export function meetingDateText(createdAt: string): string {
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return 'okänt datum'
  const long = date.toLocaleDateString('sv-SE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  })
  return `${long} (${isoDate(date)})`
}

function isoDate(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${m}-${d}`
}

function parseDue(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return ''
  const due = value.trim()
  // Rejects 2026-02-30 and the like, which Date would quietly roll over.
  return isoDate(new Date(`${due}T12:00:00`)) === due ? due : ''
}

function clean(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

/**
 * The model's answer as action items. Tolerates text or code fences around
 * the list; drops entries without text. Throws when there is no list at all,
 * so a confused answer is reported instead of stored as "no action items".
 */
export function parseActionItems(
  answer: string,
  meetingId: string,
  transcript: Transcript
): ActionItem[] {
  const start = answer.indexOf('[')
  const end = answer.lastIndexOf(']')
  const failure = new UserFacingError(
    'Modellen svarade inte med en lista över actionpunkter',
    answer.slice(0, 2000)
  )
  if (start < 0 || end < start) throw failure
  let parsed: unknown
  try {
    parsed = JSON.parse(answer.slice(start, end + 1))
  } catch {
    throw failure
  }
  if (!Array.isArray(parsed)) throw failure
  const items: ActionItem[] = []
  const version = revision(transcript)
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) continue
    const raw = entry as Record<string, unknown>
    const text = clean(raw.text, MAX_TEXT)
    if (!text) continue
    const item = {
      id: randomUUID(),
      text,
      owner: clean(raw.owner, MAX_OWNER),
      due: parseDue(raw.due)
    }
    const concern =
      raw.concern === 'osäkert' || raw.concern === 'motstridigt' ? raw.concern : undefined
    const claim = linkClaim(transcript, text, raw.sources, 0, 'åtagande', 'referat', concern)
    items.push({
      ...item,
      evidence: evidenceFor(meetingId, version, actionTarget(item), [claim])
    })
    if (items.length === MAX_ITEMS) break
  }
  return items
}

/**
 * Take the meeting's action items from its transcript and store them,
 * preserving any earlier ones. Rejects when there is no transcript or the
 * model's answer cannot be read.
 */
export async function extractActionItems(meetingId: string): Promise<ActionItem[]> {
  const meta = readMeta(meetingId)
  const transcript = readTranscript(meetingId)
  if (!meta || !transcript) {
    throw new UserFacingError('Transkript saknas — kan inte ta fram actionpunkter')
  }
  const answer = await summarize(numberedTranscript(transcript), getSummaryConfig(), {
    promptTemplate: ACTION_ITEMS_PROMPT.replace('{{mötesdatum}}', meetingDateText(meta.createdAt)),
    glossary: glossaryPromptBlock(termsForProject(meta.projectId))
  })
  const items = parseActionItems(answer, meetingId, transcript)
  if (!readMeta(meetingId)) throw new UserFacingError('Mötet finns inte längre')
  const existing = readActionItems(meetingId)
  if (existing) return existing
  writeActionItems(meetingId, items)
  return items
}

/** More than any meeting has; a cap on what the renderer may store. */
const MAX_SAVED_ITEMS = 200

/**
 * The user's edited list, cleaned the way extracted items are. Entries that
 * are not objects are dropped; an item still being typed may have no text.
 */
export function sanitizeActionItems(items: unknown): ActionItem[] {
  if (!Array.isArray(items)) return []
  const out: ActionItem[] = []
  for (const entry of items.slice(0, MAX_SAVED_ITEMS)) {
    if (typeof entry !== 'object' || entry === null) continue
    const raw = entry as Record<string, unknown>
    const atSec =
      typeof raw.atSec === 'number' && Number.isFinite(raw.atSec) && raw.atSec >= 0
        ? raw.atSec
        : undefined
    out.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : randomUUID(),
      text: typeof raw.text === 'string' ? raw.text.slice(0, MAX_TEXT) : '',
      owner: clean(raw.owner, MAX_OWNER),
      due: parseDue(raw.due),
      ...(atSec !== undefined ? { atSec } : {})
    })
  }
  return out
}

/** Store the list as the user edited it. */
export function saveActionItems(meetingId: string, items: unknown): void {
  if (!readMeta(meetingId)) throw new UserFacingError('Mötet finns inte')
  // Only main can attach evidence. An edit keeps the original references
  // for comparison and checked() flags changed fields on the next read.
  const stored = new Map(readActionItems(meetingId)?.map((i) => [i.id, i]))
  writeActionItems(
    meetingId,
    sanitizeActionItems(items).map((item) => {
      const original = stored.get(item.id)
      return { ...item, atSec: original?.atSec, evidence: original?.evidence }
    })
  )
}

/** Whether the pipeline still has to extract this meeting's action items. */
export function needsActionItems(meetingId: string): boolean {
  return readActionItems(meetingId) === undefined
}
