// The Automatisk template asks the model to start its answer with
// "Typ: <typ>", naming what kind of recording it heard. That line is not part
// of the summary: it is taken out of the text and kept on the summary, so the
// meeting view can say "Tolkad som: Föreläsning".

/** Longer than any kind the prompt offers; anything longer is not a kind. */
const MAX_KIND_LENGTH = 40

// Models sometimes dress the line up: "**Typ:** Föreläsning", "*Typ:* …",
// "- Typ: …", "# Typ: …" or "Typ: **Föreläsning**".
const KIND_LINE = /^[#>*_\s-]*Typ:\s*(.*)$/i
const MARKERS = /^[*_\s]+|[*_.\s]+$/g

/**
 * Split a model answer into the kind it named and the summary text. Only the
 * first non-empty line counts; an answer without that line comes back as it
 * was, with no kind.
 */
export function splitSummaryKind(answer: string): { kind?: string; markdown: string } {
  const lines = answer.split(/\r?\n/)
  const first = lines.findIndex((line) => line.trim() !== '')
  if (first === -1) return { markdown: answer }
  const kind = KIND_LINE.exec(lines[first])?.[1].replace(MARKERS, '')
  // A "#" means the summary's first heading ran onto the same line.
  if (!kind || kind.length > MAX_KIND_LENGTH || kind.includes('#')) return { markdown: answer }
  const rest = lines.slice(first + 1)
  while (rest.length > 0 && rest[0].trim() === '') rest.shift()
  return { kind, markdown: rest.join('\n') }
}
