import type { LabLanguage } from '../../../shared/lab'
import { edits, normalize, type ErrorPair, type Result } from './comparison'

export type Entry = {
  id: string
  at: number
  language: LabLanguage
  duration: number
  length: number
  passes: { label: string; ms: number; errors: ErrorPair[] }[]
}
export function summarize(
  id: string,
  language: LabLanguage,
  duration: number,
  results: Result[],
  reference: string,
  score: number
): Entry {
  const expected = normalize(reference)
  return {
    id,
    at: Date.now(),
    language,
    duration,
    length: expected.length,
    passes: results.map((r) => {
      const errors: ErrorPair[] = []
      if (expected.length) edits(expected, normalize(r.text), errors)
      return {
        label: r.phrases.length
          ? `Beam 4 + ordlista (${score.toLocaleString('sv-SE')})`
          : `Beam ${r.beam}`,
        ms: Math.round(r.ms),
        errors
      }
    })
  }
}

// Count independent clips, not repeated words or multiple beams on the same input.
export function recurrent(entries: Entry[]): { label: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const entry of entries) {
    for (const pass of entry.passes) {
      const seen = new Set(
        pass.errors.map(
          ([expected, heard]) =>
            `${entry.language.toUpperCase()} · ${pass.label} · ${expected || '∅'} → ${heard || '∅'}`
        )
      )
      for (const key of seen) counts.set(key, 1 + (counts.get(key) ?? 0))
    }
  }
  return Array.from(counts, ([label, count]) => ({ label, count }))
    .filter((x) => x.count > 1)
    .sort((a, b) => b.count - a.count)
}
