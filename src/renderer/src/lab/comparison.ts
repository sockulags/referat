export type Language = 'sv' | 'en'
export type Pass = { beam: 1 | 4; phrases: string[] }
export type Result = Pass & { text: string; ms: number }
export interface Request {
  wasm: string
  model: string
  vad: string
  audio: Float32Array
  language: Language
  phrases: string[]
  score: number
}
export type ResponseMessage =
  { type: 'result'; result: Result } | { type: 'ready' | 'done' | 'error' }

export function splitPhrases(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ]
}

export function passes(phrases: string[]): Pass[] {
  // TinyASR's greedy path ignores the context graph.
  const list: Pass[] = [
    { beam: 1, phrases: [] },
    { beam: 4, phrases: [] }
  ]
  if (phrases.length) list.push({ beam: 4, phrases })
  return list
}

// The clip limit bounds transcript lengths. Backtrack the minimum edit path
// so insertions and deletions don't highlight every subsequent word.
export function edits(before: string[], after: string[]): { count: number; changed: Set<number> } {
  const d = [Uint16Array.from({ length: after.length + 1 }, (_, j) => j)]
  for (let i = 1; i <= before.length; i++) {
    const row = new Uint16Array(after.length + 1)
    row[0] = i
    d.push(row)
    for (let j = 1; j <= after.length; j++) {
      row[j] =
        before[i - 1] === after[j - 1]
          ? d[i - 1][j - 1]
          : 1 + Math.min(row[j - 1], d[i - 1][j], d[i - 1][j - 1])
    }
  }
  let i = before.length,
    j = after.length
  const count = d[i][j]
  const changed = new Set<number>()
  while (j > 0) {
    if (i > 0 && before[i - 1] === after[j - 1]) {
      i--
      j--
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) i--
    else {
      if (i > 0 && d[i][j] === d[i - 1][j - 1] + 1) i--
      changed.add(--j)
    }
  }
  return { count, changed }
}

function normalize(input: string): string[] {
  return (
    input
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  )
}

export function wordError(reference: string, transcript: string): number | undefined {
  const words = normalize(reference)
  return words.length ? edits(words, normalize(transcript)).count / words.length : undefined
}
