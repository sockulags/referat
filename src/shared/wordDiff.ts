// Which words of a corrected segment differ from what was heard, so the
// transcript can mark them and show the heard words on hover. Words are
// compared without punctuation and case: the AI correction adds commas and
// capitals everywhere, and marking those would hide the words that changed.

/** A run of the corrected text, with what was heard in its place when it differs. */
export interface DiffPart {
  text: string
  /**
   * The heard words this run replaced; absent when the run is unchanged, and
   * empty when it was added at the very start.
   */
  heard?: string
}

/** Segments longer than this are shown unmarked rather than diffed. */
const MAX_WORDS = 400

function key(word: string): string {
  return word.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
}

/**
 * Split `text` into unchanged runs and changed runs, comparing it word by
 * word with `heard`. Words only removed from what was heard have nothing to
 * hover, so they are not shown; words only added are marked together with the
 * word before them. Consecutive parts are separated by one space.
 */
export function diffWords(heard: string, text: string): DiffPart[] {
  const a = heard.split(/\s+/).filter(Boolean)
  const b = text.split(/\s+/).filter(Boolean)
  if (a.length > MAX_WORDS || b.length > MAX_WORDS) return [{ text }]

  // Longest common subsequence on the word keys.
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0)
  )
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] =
        key(a[i]) === key(b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }

  const parts: DiffPart[] = []
  const keep = (word: string): void => {
    const last = parts.at(-1)
    if (last && last.heard === undefined) last.text = `${last.text} ${word}`
    else parts.push({ text: word })
  }
  /** Take the last unchanged word back out, to mark it along with what follows it. */
  const takeLastKept = (): string => {
    const last = parts.at(-1)!
    const cut = last.text.lastIndexOf(' ')
    const word = last.text.slice(cut + 1)
    if (cut === -1) parts.pop()
    else last.text = last.text.slice(0, cut)
    return word
  }

  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && key(a[i]) === key(b[j])) {
      keep(b[j])
      i++
      j++
      continue
    }
    const before = i
    const removed: string[] = []
    const added: string[] = []
    while (
      (i < a.length || j < b.length) &&
      !(i < a.length && j < b.length && key(a[i]) === key(b[j]))
    ) {
      if (j < b.length && (i >= a.length || lcs[i][j + 1] >= lcs[i + 1][j])) added.push(b[j++])
      else removed.push(a[i++])
    }
    if (added.length === 0) continue
    if (removed.length > 0) {
      parts.push({ text: added.join(' '), heard: removed.join(' ') })
    } else if (before > 0) {
      // Only added: mark it with the word before, which was heard.
      parts.push({ text: [takeLastKept(), ...added].join(' '), heard: a[before - 1] })
    } else {
      parts.push({ text: added.join(' '), heard: '' })
    }
  }

  return parts
}
