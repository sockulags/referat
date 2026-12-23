// Export a meeting's protocol to Markdown or Word (.docx), plus clipboard copy,
// and its action items as a list or a CSV file for other tools.

import { dialog, clipboard, BrowserWindow } from 'electron'
import { writeFile } from 'fs/promises'
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from 'docx'
import type { ActionItem, MeetingDetail, MeetingSummary } from '../shared/types'
import type { ExportPreview } from '../shared/minutes'
import { AGENDA_NOTICE } from '../shared/agenda'
import { resolveClaim } from '../shared/evidence'
import { formatDueDate } from '../shared/dates'
import { FOLLOW_UP_TEMPLATE_ID } from '../shared/templates'
import { getMeeting } from './storage'
import { AUTOMATIC_TEMPLATE_ID, PROTOCOL_TEMPLATE_ID } from './summaryTemplates'
import { openExternalSafe } from './security'
import { UserFacingError } from './providers/shared'

function sanitizeFilename(name: string): string {
  // Strip characters Windows disallows in filenames, collapse whitespace.
  const cleaned = name
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || 'protokoll'
}

/** Parse **bold** spans within a line into docx TextRuns. */
function inlineRuns(text: string): TextRun[] {
  const runs: TextRun[] = []
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  for (const part of parts) {
    if (!part) continue
    if (part.startsWith('**') && part.endsWith('**')) {
      runs.push(new TextRun({ text: part.slice(2, -2), bold: true }))
    } else {
      runs.push(new TextRun(part))
    }
  }
  return runs.length > 0 ? runs : [new TextRun('')]
}

/** Minimal markdown -> docx paragraphs: ## headings, bullet lists, plain paragraphs. */
function markdownToParagraphs(markdown: string): Paragraph[] {
  const out: Paragraph[] = []
  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    if (line.trim() === '') {
      continue
    }
    if (line.startsWith('### ')) {
      out.push(
        new Paragraph({ heading: HeadingLevel.HEADING_3, children: inlineRuns(line.slice(4)) })
      )
    } else if (line.startsWith('## ')) {
      out.push(
        new Paragraph({ heading: HeadingLevel.HEADING_2, children: inlineRuns(line.slice(3)) })
      )
    } else if (line.startsWith('# ')) {
      out.push(
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: inlineRuns(line.slice(2)) })
      )
    } else if (/^\s*[-*]\s+/.test(line)) {
      const text = line.replace(/^\s*[-*]\s+/, '')
      out.push(new Paragraph({ bullet: { level: 0 }, children: inlineRuns(text) }))
    } else {
      out.push(new Paragraph({ children: inlineRuns(line) }))
    }
  }
  return out
}

async function buildDocx(title: string, dateLine: string, markdown: string): Promise<Buffer> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] }),
          new Paragraph({ children: [new TextRun({ text: dateLine, italics: true })] }),
          new Paragraph({ children: [new TextRun('')] }),
          ...markdownToParagraphs(markdown)
        ]
      }
    ]
  })
  return Packer.toBuffer(doc)
}

/** The summary to act on: the one asked for, else the meeting's first. */
function pickSummary(
  meeting: MeetingDetail | null,
  summaryId?: string
): MeetingSummary | undefined {
  if (!meeting) return undefined
  return summaryId ? meeting.summaries.find((s) => s.id === summaryId) : meeting.summaries[0]
}

function preview(meeting: MeetingDetail, summary: MeetingSummary): ExportPreview {
  return {
    markdown: exportedMarkdown(meeting, summary),
    title: meeting.title,
    date: new Date(meeting.createdAt).toLocaleDateString('sv-SE')
  }
}

function documentFor(
  id: string,
  summaryId: string
): { meeting: MeetingDetail; summary: MeetingSummary } {
  const meeting = getMeeting(id)
  const summary = pickSummary(meeting, summaryId)
  if (!meeting || !summary) throw new UserFacingError('Sammanfattningen finns inte längre.')
  return { meeting, summary }
}

export function previewProtocol(id: string, summaryId: string): ExportPreview {
  const { meeting, summary } = documentFor(id, summaryId)
  return preview(meeting, summary)
}

function approvedSnapshot(current: ExportPreview, approved: ExportPreview): ExportPreview {
  if (
    current.markdown !== approved?.markdown ||
    current.title !== approved.title ||
    current.date !== approved.date
  )
    throw new UserFacingError('Innehållet har ändrats. Förhandsgranska igen.')
  return current
}

export async function exportProtocol(
  id: string,
  format: 'md' | 'docx',
  summaryId: string,
  approved: ExportPreview
): Promise<{ savedTo: string | null }> {
  const { meeting, summary } = documentFor(id, summaryId)
  const snapshot = approvedSnapshot(preview(meeting, summary), approved)

  // Name the file after the template too once there is more than one summary,
  // so exporting all of them does not produce a folder of near-identical names.
  const suffix = meeting.summaries.length > 1 ? ` - ${summary.templateName}` : ''
  const safeTitle = sanitizeFilename(`${meeting.title}${suffix}`)
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
  const options = {
    defaultPath: `${safeTitle}.${format}`,
    filters:
      format === 'md'
        ? [{ name: 'Markdown', extensions: ['md'] }]
        : [{ name: 'Word', extensions: ['docx'] }]
  }

  const result = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options)

  if (result.canceled || !result.filePath) {
    return { savedTo: null }
  }

  if (format === 'md') {
    await writeFile(result.filePath, snapshot.markdown, 'utf-8')
  } else {
    const buffer = await buildDocx(snapshot.title, snapshot.date, snapshot.markdown)
    await writeFile(result.filePath, buffer)
  }

  return { savedTo: result.filePath }
}

/** "- Skicka kravlistan — Anna (senast 17 okt)", one line per item with text. */
export function actionItemsAsList(items: ActionItem[], now: Date = new Date()): string {
  return items
    .filter((item) => item.text.trim())
    .map((item) => {
      const due = formatDueDate(item.due, now)
      const owner = item.owner.trim() ? ` — ${item.owner.trim()}` : ''
      return `- ${item.text.trim()}${owner}${due ? ` (senast ${due})` : ''}`
    })
    .join('\n')
}

/** Replace the named action sections only in the shared copy. Missing
 * structured data on older meetings is distinct from an emptied list. */
function withoutActions(markdown: string, actionsOnly: boolean): string {
  let skip = false
  return markdown
    .split(/\r?\n/)
    .filter((line) => {
      const heading = /^#{1,6}\s+(.+)$/.exec(line.trim())
      if (heading) {
        const title = heading[1].replace(/[*#:]/g, '').trim().toLowerCase()
        skip = title === 'actionpunkter' || (actionsOnly && title === 'oklart ansvar')
      }
      return !skip
    })
    .join('\n')
}

export function exportedMarkdown(
  meeting: MeetingDetail,
  summary: MeetingSummary,
  now: Date = new Date()
): string {
  const source = withActions(meeting, summary, now)
  return summary.agendaUsed ? source.trimEnd() + '\n\n' + AGENDA_NOTICE + '\n' : source
}

function withActions(meeting: MeetingDetail, summary: MeetingSummary, now: Date): string {
  if (!meeting.actionItems) return summary.markdown
  const actionsOnly = summary.templateId === 'actionpunkter'
  const base = withoutActions(summary.markdown, actionsOnly)
  const hasSection = base !== summary.markdown.replace(/\r\n/g, '\n')
  if (
    !actionsOnly &&
    !hasSection &&
    summary.templateId !== PROTOCOL_TEMPLATE_ID &&
    summary.templateId !== AUTOMATIC_TEMPLATE_ID
  )
    return summary.markdown
  const list = actionItemsAsList(meeting.actionItems, now)
  if (!list && !hasSection && !actionsOnly) return summary.markdown
  const prefix = base.trimEnd()
  if (!list && !actionsOnly) return prefix + '\n'
  return (
    (prefix ? prefix + '\n\n' : '') +
    '## Actionpunkter\n\n' +
    (list || 'Inga actionpunkter.') +
    '\n'
  )
}

function csvField(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function timestamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function actionTimes(item: ActionItem, meeting: MeetingDetail): string {
  const evidence = item.evidence
  if (!evidence) return item.atSec !== undefined ? timestamp(item.atSec) : ''
  if (item.edited || !evidence.claims[0]) return ''
  const { stale, excerpts } = resolveClaim(meeting, evidence, evidence.claims[0])
  return stale
    ? ''
    : excerpts
        .filter((s) => s.timed && Number.isFinite(s.startSec) && s.startSec >= 0)
        .map((s) => timestamp(s.startSec))
        .join(', ')
}

/**
 * The action items as CSV for Jira's importer or a spreadsheet. Semicolons,
 * because Swedish Excel reads a comma as a decimal separator, and a byte
 * order mark, so Excel opens å, ä and ö as UTF-8. Dates stay YYYY-MM-DD,
 * which every import tool reads.
 */
export function actionItemsAsCsv(items: ActionItem[], meeting: MeetingDetail): string {
  const meetingDate = meeting.createdAt.slice(0, 10)
  const rows = [
    ['Uppgift', 'Ansvarig', 'Senast', 'Möte', 'Mötesdatum', 'Sades vid'],
    ...items
      .filter((item) => item.text.trim())
      .map((item) => [
        item.text.trim(),
        item.owner.trim(),
        item.due,
        meeting.title,
        meetingDate,
        actionTimes(item, meeting)
      ])
  ]
  return '\uFEFF' + rows.map((row) => row.map(csvField).join(';')).join('\r\n') + '\r\n'
}

/**
 * Hand the meeting's action items to another tool: as a list on the
 * clipboard, or as a CSV file the user picks a place for.
 */
export async function exportActionItems(
  id: string,
  format: 'list' | 'csv'
): Promise<{ savedTo: string | null }> {
  const meeting = getMeeting(id)
  const items = meeting?.actionItems ?? []
  if (!meeting || !items.some((item) => item.text.trim())) return { savedTo: null }
  if (format === 'list') {
    clipboard.writeText(actionItemsAsList(items))
    return { savedTo: null }
  }
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
  const options = {
    defaultPath: `${sanitizeFilename(`${meeting.title} - actionpunkter`)}.csv`,
    filters: [{ name: 'CSV', extensions: ['csv'] }]
  }
  const result = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return { savedTo: null }
  await writeFile(result.filePath, actionItemsAsCsv(items, meeting), 'utf-8')
  return { savedTo: result.filePath }
}

/** Markdown as plain text for a mail body: no heading marks, bold or code ticks. */
export function markdownToPlainText(markdown: string): string {
  return markdown
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/__(.+?)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Subject and body of a follow-up email summary. The template writes the
 * subject as a "**Ämne:** …" line; without one the meeting title stands in.
 * The meeting's corrected action items follow the text.
 */
export function followUpEmail(
  meeting: MeetingDetail,
  summary: MeetingSummary,
  now: Date = new Date()
): { subject: string; body: string } {
  const lines = (
    meeting.actionItems ? withoutActions(summary.markdown, false) : summary.markdown
  ).split(/\r?\n/)
  const subjectAt = lines.findIndex((line) => /^\s*\**\s*Ämne\s*:/i.test(line))
  let subject = meeting.title
  if (subjectAt >= 0) {
    const found = lines[subjectAt]
      .replace(/^\s*\**\s*Ämne\s*:\s*\**/i, '')
      .replace(/\*+/g, '')
      .trim()
    if (found) subject = found
    lines.splice(subjectAt, 1)
  }
  let body = markdownToPlainText(lines.join('\n'))
  const list = actionItemsAsList(meeting.actionItems ?? [], now)
  if (list) body += `\n\nActionpunkter:\n${list}`
  return { subject, body }
}

/** Mail clients and Windows cut mailto: links somewhere past 2,000 characters. */
const MAILTO_LIMIT = 1800

function mailto(subject: string, body?: string): string {
  const params = [`subject=${encodeURIComponent(subject)}`]
  if (body !== undefined) params.push(`body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`)
  return `mailto:?${params.join('&')}`
}

/**
 * Open a follow-up email summary as a draft in the user's mail program. A
 * body too long for a mailto: link is copied instead, and the draft opens
 * with the subject only; `copied` tells the renderer to say so.
 */
export async function openFollowUpEmail(
  id: string,
  summaryId: string
): Promise<{ copied: boolean }> {
  const meeting = getMeeting(id)
  const summary = pickSummary(meeting, summaryId)
  if (!meeting || !summary || summary.templateId !== FOLLOW_UP_TEMPLATE_ID) {
    throw new UserFacingError('Det finns inget uppföljningsmejl att öppna')
  }
  const { subject, body } = followUpEmail(meeting, summary)
  const full = mailto(subject, body)
  if (full.length <= MAILTO_LIMIT) {
    await openExternalSafe(full)
    return { copied: false }
  }
  clipboard.writeText(body)
  await openExternalSafe(mailto(subject))
  return { copied: true }
}

export function copyProtocol(id: string, summaryId: string, approved: ExportPreview): void {
  const snapshot = approvedSnapshot(previewProtocol(id, summaryId), approved)
  clipboard.writeText(snapshot.markdown)
}
