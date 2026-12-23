import type { Claim, Evidence } from '../../shared/evidence'
import type { ActionItem, Transcript } from '../../shared/types'
import type { Fact } from './swedish'

export interface Prediction {
  text: string
  claim: Claim
  owner?: string
  due?: string
}

export function statements({
  markdown,
  evidence
}: {
  markdown: string
  evidence: Evidence
}): Prediction[] {
  const lines = markdown.split('\n')
  return evidence.claims.map((claim) => ({ claim, text: lines[claim.line] }))
}

export function commitments(items: ActionItem[]): Prediction[] {
  return items.map(({ text, owner, due, evidence }) => ({
    text,
    owner,
    due,
    claim: evidence!.claims[0]
  }))
}

type Rate = number | null
interface Scores {
  facts: Rate
  omitted: string[]
  unmatched: string[]
  decisions?: { precision: Rate; recall: Rate }
  commitments?: { precision: Rate; recall: Rate; owner: Rate; deadline: Rate }
  validReferences: Rate
  uncited: number
  supportedFacts: Rate
  conflicts: Rate
  abstained?: boolean
  correctAnswer?: boolean
}

function ratio(hits: number, total: number): number | null {
  return total ? hits / total : null
}

/** One-to-one matching so repetitions can't inflate recall. The semantic
 * proxy requires both the annotated fact AND the exact annotated source set.
 * Unmatched text needs human review, it isn't necessarily hallucination. */
export function score(
  t: Transcript,
  expected: Fact[],
  actual: Prediction[],
  task: 'minutes' | 'actions' | 'answer'
): Scores {
  const addresses = new Set(t.segments.map((s) => s.id))
  const remaining = new Set(expected)
  const extra: string[] = []
  let valid = 0,
    cited = 0,
    supported = 0,
    owners = 0,
    dates = 0,
    decisions = 0,
    conflicts = 0
  for (const p of actual) {
    const c = p.claim
    valid += c.segmentIds.filter((id) => addresses.has(id)).length
    cited += c.segmentIds.length + c.invalid
    const f = [...remaining].find(
      (f) =>
        (task === 'answer' && f.shortAnswer ? f.shortAnswer : f.match).every((re) =>
          re.test(p.text)
        ) &&
        !f.reject?.test(p.text) &&
        (task !== 'minutes' || !f.kind || f.kind === c.kind)
    )
    if (!f) {
      extra.push(p.text)
      continue
    }
    remaining.delete(f)
    if (task === 'minutes' && f.kind === 'beslut') decisions++
    const owner = task !== 'actions' || p.owner?.toLowerCase() === f.owner?.toLowerCase()
    const due = task !== 'actions' || p.due === f.due
    if (owner) owners++
    if (due) dates++
    const conflict = !f.conflict || c.concern === 'motstridigt'
    if (f.conflict && conflict) conflicts++
    const ids = f.sources.map((n) => t.segments[n - 1]?.id)
    if (
      owner &&
      due &&
      conflict &&
      !c.invalid &&
      ids.length === c.segmentIds.length &&
      ids.every((id) => id && c.segmentIds.includes(id))
    )
      supported++
  }
  const found = expected.length - remaining.size
  const actions = task === 'actions'
  const abstained = actual.some((p) =>
    /nämn(?:des|s) inte|inte (?:upp|nämn|framgår|angivet|bestämt)|framgår inte|saknas|oklart|inget (?:svar|underlag)|kan inte avgör/i.test(
      p.text
    )
  )
  return {
    facts: ratio(found, expected.length),
    omitted: [...remaining].map((f) => f.name),
    unmatched: extra,
    decisions:
      task === 'minutes'
        ? {
            precision: ratio(decisions, actual.filter((p) => p.claim.kind === 'beslut').length),
            recall: ratio(decisions, expected.filter((f) => f.kind === 'beslut').length)
          }
        : undefined,
    commitments: actions
      ? {
          precision: ratio(found, actual.length),
          recall: ratio(found, expected.length),
          owner: ratio(owners, expected.length),
          deadline: ratio(dates, expected.length)
        }
      : undefined,
    validReferences: ratio(valid, cited),
    uncited: actual.filter((p) => !p.claim.segmentIds.length).length,
    supportedFacts: ratio(supported, expected.length),
    conflicts: ratio(conflicts, expected.filter((f) => f.conflict).length),
    abstained: task === 'answer' ? abstained : undefined,
    correctAnswer:
      task === 'answer'
        ? expected.length
          ? found === expected.length && !extra.length
          : abstained &&
            actual.length === 1 &&
            !actual[0].claim.segmentIds.length &&
            !/\d|\b(?:anna|anne|kim)\b/i.test(actual[0].text)
        : undefined
  }
}
