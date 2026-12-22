import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { MeetingQuestion, Transcript } from '../shared/types'
import type { AgentSession, AgentTurnOptions } from './providers/agent'
import { AgentError } from './providers/agent'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

let transcript: Transcript
const stored = new Map<string, MeetingQuestion[]>()
const addSummary = vi.fn<(...a: unknown[]) => { id: string }>(() => ({ id: 'sum1' }))
const deleted = new Set<string>()

vi.mock('./storage', () => ({
  readMeta: (id: string) =>
    deleted.has(id) ? null : { id, title: 'Rekryteringsmöte', createdAt: '2026-10-09T08:00:00Z' },
  readTranscript: () => transcript,
  readQuestions: (id: string) => stored.get(id) ?? [],
  addQuestion: (id: string, question: string, answer: string) => {
    const entry = { id: `q${(stored.get(id) ?? []).length + 1}`, question, answer, askedAt: '' }
    stored.set(id, [...(stored.get(id) ?? []), entry])
    return entry
  },
  addSummary: (...a: unknown[]) => addSummary(...a),
  markQuestionSaved: (id: string, questionId: string, summaryId: string) => {
    const list = stored.get(id) ?? []
    const found = list.find((q) => q.id === questionId)
    return found && { ...found, savedAs: summaryId }
  }
}))

let config = { backend: 'codex', model: '' }
vi.mock('./settings', () => ({ getSummaryConfig: () => config }))

/** A scripted agent session: answers in turn, streamed in two pieces. */
class FakeSession implements AgentSession {
  prompts: string[] = []
  closed = false
  /** Set to hold the next turn until the test calls it. */
  hold: Promise<void> | null = null
  constructor(private readonly answers: (string | Error)[]) {}
  async send(prompt: string, options: AgentTurnOptions): Promise<string> {
    this.prompts.push(prompt)
    if (this.hold) await this.hold
    if (this.closed) throw new AgentError('Codex avslutades')
    const answer = this.answers.shift() ?? 'svar'
    if (answer instanceof Error) throw answer
    const half = Math.ceil(answer.length / 2)
    options.onDelta?.(answer.slice(0, half))
    options.onDelta?.(answer.slice(half))
    return answer
  }
  close(): void {
    this.closed = true
  }
}

const sessions: FakeSession[] = []
let nextAnswers: (string | Error)[][] = []
const askSummaryProvider = vi.fn(async () => 'HTTP-svar')

vi.mock('./providers/summary', () => ({
  askSummaryProvider: (...a: unknown[]) => askSummaryProvider(...(a as [])),
  openSummaryAgent: async () => {
    const session = new FakeSession(nextAnswers.shift() ?? [])
    sessions.push(session)
    return session
  },
  userFacingAgentError: (err: unknown) => err
}))

const {
  answerSummaryName,
  askQuestion,
  closeQuestionSession,
  questionMaterial,
  questionPrompt,
  saveAnswerAsSummary
} = await import('./questions')

const meetingTranscript: Transcript = {
  language: 'sv',
  text: 'Budgeten är slut. Vi väntar.',
  segments: [
    { startSec: 0, endSec: 6, text: 'Hej allihop.', speaker: 'S1' },
    { startSec: 80, endSec: 90, text: 'Budgeten är slut.', speaker: 'S2' }
  ],
  speakers: { S1: 'Bertil', S2: 'Anna' }
}

beforeEach(() => {
  vi.useRealTimers()
  closeQuestionSession()
  deleted.clear()
  transcript = meetingTranscript
  stored.clear()
  sessions.length = 0
  nextAnswers = []
  config = { backend: 'codex', model: '' }
  askSummaryProvider.mockClear()
  addSummary.mockClear()
})

describe('question prompts', () => {
  it('gives the model the transcript with segment numbers and speakers', () => {
    const material = questionMaterial(
      { id: 'm1', title: 'Rekryteringsmöte', createdAt: '2026-10-09T08:00:00Z' } as never,
      meetingTranscript
    )
    expect(material).toContain('Inspelning: Rekryteringsmöte')
    expect(material).toContain('[2] Anna: Budgeten är slut.')
    expect(material).toContain('säg att det inte nämndes')
  })

  it('puts earlier questions between the material and the new question', () => {
    const history = [{ id: 'q1', question: 'Vem öppnade?', answer: 'Bertil.', askedAt: '' }]
    const prompt = questionPrompt('MATERIAL', history, 'Och budgeten?')
    expect(prompt).toBe(
      'MATERIAL\n\nTidigare frågor och svar:\n\nFråga: Vem öppnade?\nSvar: Bertil.\n\nFråga: Och budgeten?'
    )
  })

  it('sends only the question to a session that has the rest', () => {
    expect(questionPrompt(null, [], 'Och budgeten?')).toBe('Fråga: Och budgeten?')
  })
})

describe('askQuestion with an agent', () => {
  it('keeps the session open, so a follow-up sends only the question', async () => {
    nextAnswers = [['Anna sa att budgeten är slut (runt 1:20).', 'Nej.']]
    const streamed: string[] = []

    const first = await askQuestion('m1', ' Vad sa Anna om budgeten? ', (t) => streamed.push(t))
    const second = await askQuestion('m1', 'Något mer?', () => undefined)

    expect(sessions).toHaveLength(1)
    const [opening, followUp] = sessions[0].prompts
    expect(opening).toContain('[2] Anna: Budgeten är slut.')
    expect(opening.endsWith('Fråga: Vad sa Anna om budgeten?')).toBe(true)
    expect(followUp).toBe('Fråga: Något mer?')
    expect(streamed).toEqual([
      '',
      'Anna sa att budgeten ',
      'Anna sa att budgeten är slut (runt 1:20).'
    ])
    expect(first.answer).toBe('Anna sa att budgeten är slut (runt 1:20).')
    expect(stored.get('m1')).toEqual([first, second])
  })

  it('rebuilds a session from the stored questions, as after a restart', async () => {
    stored.set('m1', [{ id: 'q1', question: 'Vem öppnade?', answer: 'Bertil.', askedAt: '' }])

    await askQuestion('m1', 'Och budgeten?', () => undefined)

    expect(sessions[0].prompts[0]).toContain('Fråga: Vem öppnade?\nSvar: Bertil.')
  })

  it('starts over in a new session when the open one has ended', async () => {
    stored.set('m1', [])
    nextAnswers = [['Första.', new AgentError('Codex avslutades')], ['Andra.']]
    await askQuestion('m1', 'Första frågan?', () => undefined)

    const answer = await askQuestion('m1', 'Andra frågan?', () => undefined)

    expect(answer.answer).toBe('Andra.')
    expect(sessions[0].closed).toBe(true)
    expect(sessions[1].prompts[0]).toContain('Fråga: Första frågan?\nSvar: Första.')
    expect(sessions[1].prompts[0].endsWith('Fråga: Andra frågan?')).toBe(true)
  })

  it('clears what a failed turn streamed before the new session answers', async () => {
    nextAnswers = [['Första.', new AgentError('Codex avslutades')], ['Andra.']]
    await askQuestion('m1', 'Första frågan?', () => undefined)
    const streamed: string[] = []

    await askQuestion('m1', 'Andra frågan?', (t) => streamed.push(t))

    expect(streamed).toEqual(['', '', 'And', 'Andra.'])
  })

  it('does not redo a question whose meeting was deleted meanwhile', async () => {
    await askQuestion('m1', 'Första frågan?', () => undefined)
    let release = (): void => undefined
    sessions[0].hold = new Promise((resolve) => (release = resolve))

    const asking = askQuestion('m1', 'Andra frågan?', () => undefined)
    await vi.waitFor(() => expect(sessions[0].prompts).toHaveLength(2))
    deleted.add('m1')
    closeQuestionSession('m1')
    release()

    await expect(asking).rejects.toThrow('Codex avslutades')
    expect(sessions).toHaveLength(1)
    expect(stored.get('m1')).toHaveLength(1)
  })

  it('leaves another meeting alone when one meeting is deleted', async () => {
    await askQuestion('m1', 'Fråga?', () => undefined)
    closeQuestionSession('m2')
    expect(sessions[0].closed).toBe(false)
    closeQuestionSession('m1')
    expect(sessions[0].closed).toBe(true)
  })

  it('closes a session after ten quiet minutes', async () => {
    vi.useFakeTimers()
    await askQuestion('m1', 'Fråga?', () => undefined)
    vi.advanceTimersByTime(9 * 60_000)
    expect(sessions[0].closed).toBe(false)
    vi.advanceTimersByTime(60_000)
    expect(sessions[0].closed).toBe(true)

    await askQuestion('m1', 'En till?', () => undefined)
    expect(sessions).toHaveLength(2)
  })

  it('does not wait a second time after a timeout', async () => {
    nextAnswers = [['Första.', new AgentError('Codex svarar inte (timeout)')]]
    await askQuestion('m1', 'Första frågan?', () => undefined)

    await expect(askQuestion('m1', 'Andra frågan?', () => undefined)).rejects.toThrow('timeout')
    expect(sessions).toHaveLength(1)
    expect(sessions[0].closed).toBe(true)
    expect(stored.get('m1')).toHaveLength(1)
  })

  it('opens a new session for another meeting or a changed transcript', async () => {
    await askQuestion('m1', 'Fråga?', () => undefined)
    await askQuestion('m2', 'Fråga?', () => undefined)
    expect(sessions[0].closed).toBe(true)

    transcript = { ...meetingTranscript, segments: meetingTranscript.segments.slice(1) }
    await askQuestion('m2', 'Fråga igen?', () => undefined)
    expect(sessions).toHaveLength(3)
    expect(sessions[1].closed).toBe(true)
  })

  it('answers one question at a time', async () => {
    const first = askQuestion('m1', 'Första?', () => undefined)
    await expect(askQuestion('m1', 'Andra?', () => undefined)).rejects.toThrow(
      'Vänta tills förra svaret är klart'
    )
    await first
  })

  it('stores nothing when the answer is empty', async () => {
    nextAnswers = [['  ']]
    await expect(askQuestion('m1', 'Fråga?', () => undefined)).rejects.toThrow('tomt svar')
    expect(stored.get('m1')).toBeUndefined()
    // The session saw a question that was never stored.
    expect(sessions[0].closed).toBe(true)
  })
})

describe('askQuestion over HTTP', () => {
  it('sends the transcript and every earlier question with each call', async () => {
    config = { backend: 'http', model: 'mock-llm' }
    stored.set('m1', [{ id: 'q1', question: 'Vem öppnade?', answer: 'Bertil.', askedAt: '' }])

    const answer = await askQuestion('m1', 'Och budgeten?', () => undefined)

    const prompt = (askSummaryProvider.mock.calls[0] as unknown[])[0] as string
    expect(prompt).toContain('[2] Anna: Budgeten är slut.')
    expect(prompt).toContain('Fråga: Vem öppnade?\nSvar: Bertil.')
    expect(prompt.endsWith('Fråga: Och budgeten?')).toBe(true)
    expect(answer.answer).toBe('HTTP-svar')
    expect(sessions).toHaveLength(0)
  })
})

describe('saving an answer as a summary', () => {
  it('names the summary after the question', async () => {
    await askQuestion('m1', 'Vad sa Anna om budgeten?', () => undefined)

    const marked = saveAnswerAsSummary('m1', 'q1')

    expect(marked).toMatchObject({ id: 'q1', savedAs: 'sum1' })
    expect(addSummary).toHaveBeenCalledWith('m1', {
      templateId: 'fraga',
      templateName: 'Vad sa Anna om budgeten?',
      focus: '',
      markdown: 'svar'
    })
  })

  it('cuts a long question at a word', () => {
    const name = answerSummaryName(`${'ord '.repeat(30)}slut`)
    expect(name.length).toBeLessThanOrEqual(81)
    expect(name.endsWith('ord…')).toBe(true)
  })
})
