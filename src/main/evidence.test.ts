import { describe, it, expect, vi } from 'vitest'
import { identify, numberedTranscript, readClaims, revision } from './evidence'
import { playable, resolveClaim } from '../shared/evidence'
import { applyGlossary } from './glossary'
import { applyCorrection } from './transcriptCorrection'
import { examples } from './evaluation/swedish'
import { score, statements, commitments } from './evaluation/score'
import { parseActionItems } from './actionItems'
import type { MeetingDetail, Transcript } from '../shared/types'
vi.mock('electron', () => ({ app: {} }))

const pilot = examples[1]
const t = pilot.transcript
const changed = '- Pilotstart flyttas till 19 juni. [[beslut|referat|ok|3,6]]'
const rejection = '- Nattdrift avslogs. [[avslag|referat|ok|1,2]]'

function detail(transcript: Transcript): MeetingDetail {
  return {
    ...pilot.meta,
    summaries: [],
    audioSegments: 1,
    transcript,
    transcriptRevision: revision(transcript)
  }
}

describe('evidence resolution', () => {
  it('keeps neighbouring turns separate and never exposes persistent ids', () => {
    const lines = numberedTranscript(examples[2].transcript)
    expect(lines).toContain('[1] Anna Berg: Budgeten')
    expect(lines).toContain('[2] Anna Berg: Jag sa fel')
    expect(lines).not.toContain('s1')
  })
  it('binds multiple sources once in time order and counts broken addresses', () => {
    const { markdown, evidence } = readClaims(
      pilot.meta.id,
      t,
      changed.replace('3,6', '6,3,6,0,-1,30,no')
    )
    expect(markdown).toBe('- Pilotstart flyttas till 19 juni.')
    expect(resolveClaim(detail(t), evidence, evidence.claims[0])).toEqual({
      excerpts: [t.segments[2], t.segments[5]],
      stale: false,
      missing: 4
    })
    expect(
      resolveClaim({ ...detail(t), id: 'another' }, evidence, evidence.claims[0]).excerpts
    ).toEqual([])
  })
  it('resolves literal quotes only and never manufactures links from unstructured times', () => {
    const { evidence } = readClaims(
      pilot.meta.id,
      t,
      [
        'Jag föreslår nattdrift. [[förslag|citat|ok|1]]',
        'Jag godkänner nattdrift. [[beslut|citat|ok|1]]',
        'Runt 0:08.',
        'Slutsats. [[uppgift|slutsats|ok|2]]',
        'Text [[okänd|form|ok|1]]'
      ].join('\n')
    )
    expect(evidence.claims.map((c) => c.segmentIds)).toEqual([['s1'], [], [], ['s2'], []])
    expect(evidence.claims[3].form).toBe('slutsats')
  })
  it('separates proposals, rejections and a decision that contradicts them', () => {
    const { evidence } = readClaims(pilot.meta.id, t, 'Nattdrift införs. [[beslut|referat|ok|1,2]]')
    expect(evidence.claims[0]).toMatchObject({ concern: 'motstridigt', segmentIds: ['s1', 's2'] })
  })
  it('detects an explicitly superseded date and preserves decisions in headings', () => {
    const result = readClaims(
      pilot.meta.id,
      t,
      '### Piloten börjar 12 juni [[beslut|referat|ok|3]]'
    )
    expect(result.evidence.claims[0]).toMatchObject({ concern: 'motstridigt', segmentIds: ['s3'] })
  })
  it('keeps different claims separate even on a single line', () => {
    const result = readClaims(pilot.meta.id, t, changed + ' ' + rejection)
    expect(result.markdown).not.toContain('[[')
    expect(result.evidence.claims.map((c) => c.segmentIds)).toEqual([
      ['s3', 's6'],
      ['s1', 's2']
    ])
  })
  it('flags missing, replaced, renamed and edited sources without rebinding by position', () => {
    const { evidence } = readClaims(pilot.meta.id, t, changed)
    const resolve = (next: Transcript): ReturnType<typeof resolveClaim> =>
      resolveClaim(detail(next), evidence, evidence.claims[0])
    expect(resolve({ ...t, segments: t.segments.slice(0, 5) })).toMatchObject({
      stale: true,
      missing: 1
    })
    expect(
      resolve(identify({ ...t, segments: t.segments.map((s) => ({ ...s, id: undefined })) }))
        .missing
    ).toBe(2)
    expect(resolve({ ...t, speakers: { A: 'Bo' } }).stale).toBe(true)
    const corrected = applyCorrection(
      t,
      t.segments.map((s) => s.text.replace('19', '20'))
    )
    expect(resolve(corrected)).toMatchObject({ stale: true, missing: 0 })
    expect(resolve(corrected).excerpts[1].originalText).toContain('19 juni')
    const edited = applyGlossary(t, [
      { id: 'term', canonical: 'drift nattetid', variants: ['nattdrift'], updatedAt: '' }
    ]).transcript
    expect(resolve(edited).stale).toBe(true)
    expect(resolve(applyGlossary(edited, []).transcript).stale).toBe(false)
  })
  it('keeps text but never plays missing, partial, untimed or out-of-range audio', () => {
    const meeting = detail(t)
    const segment = t.segments[2]
    expect(playable(meeting, segment)).toBe(true)
    for (const audioSegments of [0, 2])
      expect(playable({ ...meeting, audioSegments }, segment)).toBe(false)
    expect(playable(meeting, { ...segment, timed: undefined })).toBe(false)
    expect(playable(meeting, { ...segment, startSec: -1 })).toBe(false)
    expect(playable({ ...meeting, durationSec: segment.startSec }, segment)).toBe(false)
  })
})

describe('Swedish gold cases', () => {
  it.each(examples)('stores real, numbered source locations for $meta.title', (example) => {
    const { minutes, actions, questions, transcript } = example
    for (const f of [
      ...minutes,
      ...actions,
      ...questions.flatMap((q) => (q.answer ? [q.answer] : []))
    ]) {
      expect(f.sources.length).toBeGreaterThan(0)
      for (const n of f.sources) expect(transcript.segments[n - 1]?.text).toBeTruthy()
    }
  })
  it('rejects the proposed amount even when it points at a real decision', () => {
    const example = examples.find((e) => e.meta.id === 'Dagordning')!
    const evaluate = (amount: string): ReturnType<typeof score> =>
      score(
        example.transcript,
        example.minutes,
        statements(
          readClaims(
            example.meta.id,
            example.transcript,
            `Inköpstaket blir ${amount} kr. [[beslut|referat|ok|2]]`
          )
        ),
        'minutes'
      )
    expect(evaluate('90 000')).toMatchObject({ validReferences: 1, supportedFacts: 0, facts: 0 })
    expect(evaluate('65 000')).toMatchObject({ validReferences: 1, supportedFacts: 1, facts: 1 })
  })
  it('distinguishes real addresses, annotated support, factual recall and invented decisions', () => {
    const evaluate = (answer: string): ReturnType<typeof score> =>
      score(t, pilot.minutes, statements(readClaims(pilot.meta.id, t, answer)), 'minutes')
    expect(evaluate(changed + '\n' + rejection)).toMatchObject({
      facts: 1,
      supportedFacts: 1,
      decisions: { precision: 1, recall: 1 }
    })
    expect(
      evaluate(changed.replace('3,6', '1,2') + '\nNy lön. [[beslut|referat|ok|4]]')
    ).toMatchObject({
      validReferences: 1,
      facts: 0.5,
      supportedFacts: 0,
      decisions: { precision: 0.5, recall: 1 },
      omitted: ['ingen nattdrift']
    })
    expect(evaluate(changed.replace('19 juni', '12 juni')).facts).toBe(0)
  })
  it('scores responsibility, relative deadlines and citations separately', () => {
    const evaluate = (owner: string, due: string): ReturnType<typeof score> =>
      score(
        t,
        pilot.actions,
        commitments(
          parseActionItems(
            JSON.stringify([{ owner, due, text: 'Skicka rapporten', sources: [4, 5] }]),
            pilot.meta.id,
            t
          )
        ),
        'actions'
      )
    expect(evaluate('Anne Berg', '2026-06-05')).toMatchObject({
      supportedFacts: 1,
      commitments: { owner: 1, deadline: 1 }
    })
    expect(evaluate('Anna Berg', '2026-06-05')).toMatchObject({
      supportedFacts: 0,
      commitments: { owner: 0, deadline: 1 }
    })
    expect(evaluate('Anne Berg', '2026-06-12').commitments?.deadline).toBe(0)
  })
  it('counts explicit abstention, conflicting sources and distant turns', () => {
    const evaluate = (n: number, i: number, answer: string): ReturnType<typeof score> => {
      const e = examples[n],
        f = e.questions[i].answer
      return score(
        e.transcript,
        f ? [f] : [],
        statements(readClaims(e.meta.id, e.transcript, answer)),
        'answer'
      )
    }
    expect(evaluate(0, 1, 'Priset framgår inte.').correctAnswer).toBe(true)
    expect(evaluate(0, 1, 'Servern kostar 20 kr.').correctAnswer).toBe(false)
    expect(
      evaluate(2, 1, '24 eller 42 licenser. [[uppgift|referat|motstridigt|3,4]]')
    ).toMatchObject({ conflicts: 1, supportedFacts: 1 })
    const long = examples[4].transcript
    expect(long.text.length).toBeGreaterThan(100000)
    expect(
      evaluate(4, 0, 'Arkivering i 7 år. [[beslut|referat|ok|1,' + long.segments.length + ']]')
        .supportedFacts
    ).toBe(1)
  })
})
