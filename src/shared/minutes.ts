import type { Evidence } from './evidence'

export interface Section {
  id: string
  text: string
  comment: string
  locked: boolean
}

export interface MinutesVersion {
  id: string
  savedAt: string
  sections: Section[]
  evidence?: Evidence
}

export interface MinutesEdit {
  base: string
  sections: Section[]
  restore?: string
  proposal?: string
  /** Explicitly inserted verbatim transcript excerpts, verified again on save. */
  quoteIds?: string[]
}

export interface RewriteRequest {
  base: string
  sectionId: string
  start: number
  end: number
  instruction: string
}

export interface Proposal {
  id: string
  text: string
}

export interface ExportPreview {
  markdown: string
  title: string
  date: string
}

export function asMarkdown(sections: Section[]): string {
  return sections.map((s) => s.text).join('\n')
}

/** Keep headings with their paragraphs. Heading-free templates start as one section. */
export function sectionsFrom(markdown: string): Section[] {
  return markdown
    .replace(/\r\n/g, '\n')
    .split(/\n(?=#{1,6}[ \t])/)
    .map((text, i) => ({
      id: 'part-' + i,
      text,
      comment: '',
      locked: false
    }))
}

export function splitSection(sections: Section[], i: number, at: number, id: string): Section[] {
  const s = sections[i]
  const before = s.text.slice(0, at).trimEnd()
  const after = s.text.slice(at).trimStart()
  if (s.locked || !before.trim() || !after.trim()) return sections
  return [
    ...sections.slice(0, i),
    { ...s, text: before },
    { ...s, id, text: after, comment: '' },
    ...sections.slice(i + 1)
  ]
}

export function mergeSections(sections: Section[], i: number): Section[] {
  const a = sections[i],
    b = sections[i + 1]
  if (!b || a.locked || b.locked) return sections
  return [
    ...sections.slice(0, i),
    {
      ...a,
      text: a.text + '\n' + b.text,
      comment: [a.comment, b.comment].filter(Boolean).join('\n\n')
    },
    ...sections.slice(i + 2)
  ]
}

export function moveSection(sections: Section[], i: number, to: number): Section[] {
  if (!sections[to] || i === to) return sections
  const next = sections.slice()
  next.splice(to, 0, ...next.splice(i, 1))
  return next
}

/** Locked wording can move. Unlock it in a separate save before replacing it. */
export function keepsLocks(previous: Section[], next: Section[]): boolean {
  return previous.every((s) => !s.locked || next.some((n) => n.id === s.id && n.text === s.text))
}

/** Every join between sections contributes one line break. */
export function firstLine(sections: Section[], index: number): number {
  return sections.slice(0, index).reduce((n, s) => n + s.text.split('\n').length, 0)
}

/** Keep an excerpt only for an unambiguous, unchanged line. Reordering
 * alone must not move references to the new occupant of a line number. */
export function reanchor(
  previous: string,
  evidence: Evidence,
  markdown: string
): Evidence['claims'] {
  const before = previous.split(/\r?\n/)
  const after = markdown.split(/\r?\n/)
  if (previous === markdown) return evidence.claims
  const unique = (lines: string[]): Map<string, number> => {
    const index = new Map<string, number>()
    lines.forEach((s, i) => index.set(s, index.has(s) ? -1 : i))
    return index
  }
  const old = unique(before),
    fresh = unique(after)
  const claims = new Map(evidence.claims.map((c) => [c.line, c]))
  return after.flatMap((s, line): Evidence['claims'] => {
    if (!s.trim()) return []
    const claim = fresh.get(s) === line ? claims.get(old.get(s) ?? -1) : undefined
    if (claim) return [{ ...claim, line }]
    if (/^#{1,6}\s/.test(s)) return []
    return [{ line, kind: 'uppgift', form: 'referat', segmentIds: [], invalid: 0 }]
  })
}
