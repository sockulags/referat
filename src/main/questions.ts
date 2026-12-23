// Questions about one meeting, answered from its transcript.
//
// With Codex or Claude the meeting gets an agent session that stays open while
// questions keep coming, so a follow-up sends only the question. The session
// is rebuilt from questions.json whenever it is gone: after a restart, an idle
// close, a settings change, a changed transcript or a failure. HTTP backends
// keep no session, so every call carries the transcript and the earlier
// questions. One question is answered at a time.

import type { MeetingMeta, MeetingQuestion, Transcript } from '../shared/types'
import {
  addQuestion,
  addSummary,
  markQuestionSaved,
  readMeta,
  readQuestions,
  readTranscript
} from './storage'
import { getSummaryConfig, type SummaryConfig } from './settings'
import { askSummaryProvider, openSummaryAgent, userFacingAgentError } from './providers/summary'
import { AgentError, TEXT_ONLY_INSTRUCTIONS, type AgentSession } from './providers/agent'
import { UserFacingError } from './providers/shared'
import { numberedTranscript, readClaims, SOURCE_INSTRUCTIONS } from './evidence'
import { meetingDateText } from './actionItems'
import { ANSWER_TEMPLATE_ID } from './summaryTemplates'

/** A first turn carries the whole transcript; give it time. */
const QUESTION_TIMEOUT_MS = 5 * 60_000
/** An open session costs a running agent process; close it once questions stop. */
const SESSION_IDLE_MS = 10 * 60_000
/** A summary named after a long question gets its start. */
const MAX_SUMMARY_NAME = 80

const QUESTION_INTRO = `Du svarar på frågor om en inspelning utifrån transkriptet nedan. Varje rad börjar med sitt nummer.

- Svara kort och sakligt på svenska, i markdown.
- Vid motstridiga besked, redovisa båda. Tidigare svar är inte källor.
- Togs det inte upp i inspelningen, säg att det inte nämndes. Gissa inte och svara inte med något annat i stället.`

/** What every new session or HTTP call gets: the instructions and the transcript. */
export function questionMaterial(meta: MeetingMeta, transcript: Transcript): string {
  return [
    QUESTION_INTRO,
    SOURCE_INSTRUCTIONS,
    `Inspelning: ${meta.title}, ${meetingDateText(meta.createdAt)}`,
    `Transkript:\n${numberedTranscript(transcript)}`
  ].join('\n\n')
}

/** The question as one turn, after the material when the receiver has not seen it. */
export function questionPrompt(
  material: string | null,
  history: MeetingQuestion[],
  question: string
): string {
  const parts: string[] = []
  if (material !== null) {
    parts.push(material)
    if (history.length > 0) {
      const earlier = history.map((q) => `Fråga: ${q.question}\nSvar: ${q.answer}`)
      parts.push(`Tidigare frågor och svar:\n\n${earlier.join('\n\n')}`)
    }
  }
  parts.push(`Fråga: ${question}`)
  return parts.join('\n\n')
}

interface OpenSession {
  /** The meeting, backend, model and material the session was started with. */
  key: string
  session: AgentSession
  idle?: ReturnType<typeof setTimeout>
}

let current: OpenSession | null = null
let asking = false

/** Close one session, and forget it if it is the open one. */
function closeSession(open: OpenSession): void {
  clearTimeout(open.idle)
  open.session.close()
  if (current === open) current = null
}

/** Close the open session, if any; with a meeting id, only that meeting's. */
export function closeQuestionSession(meetingId?: string): void {
  if (!current) return
  if (meetingId !== undefined && !current.key.startsWith(`${meetingId}\n`)) return
  closeSession(current)
}

function sessionKey(meetingId: string, config: SummaryConfig, material: string): string {
  return [meetingId, config.backend, config.model, config.effort, material].join('\n')
}

function isTimeout(err: unknown): boolean {
  return err instanceof AgentError && /timeout/i.test(err.message)
}

/** One turn, with the answer so far passed on whole as it grows. */
async function turn(
  open: OpenSession,
  prompt: string,
  onText: (text: string) => void
): Promise<string> {
  clearTimeout(open.idle)
  let text = ''
  // A retry starts over; clear what the failed turn showed.
  onText(text)
  const answer = await open.session.send(prompt, {
    timeoutMs: QUESTION_TIMEOUT_MS,
    onDelta: (delta) => {
      text += delta
      onText(text.replace(/ *\[\[[^\]\n]*(?:\]\]|\]?$)/g, ''))
    }
  })
  // A session closed or replaced meanwhile is not kept alive, and never closes another.
  if (current === open) {
    open.idle = setTimeout(() => closeSession(open), SESSION_IDLE_MS)
    open.idle.unref?.()
  }
  return answer
}

async function askAgent(
  key: string,
  config: SummaryConfig,
  material: string,
  history: MeetingQuestion[],
  question: string,
  onText: (text: string) => void
): Promise<string> {
  const reused = current?.key === key ? current : null
  if (reused) {
    try {
      return await turn(reused, questionPrompt(null, history, question), onText)
    } catch (err) {
      // Closed here on purpose (the meeting was deleted, the app quits): nothing to redo.
      const closedHere = current !== reused
      closeSession(reused)
      // A session that went quiet would make a retry wait just as long.
      if (closedHere || isTimeout(err)) throw userFacingAgentError(err)
      // Codex can end an app-server that sat idle; a new session gets everything again.
    }
  }
  closeQuestionSession()
  const opened: OpenSession = {
    key,
    session: await openSummaryAgent(config, TEXT_ONLY_INSTRUCTIONS)
  }
  current = opened
  try {
    return await turn(opened, questionPrompt(material, history, question), onText)
  } catch (err) {
    closeSession(opened)
    throw userFacingAgentError(err)
  }
}

/**
 * Answer a question about the meeting and store it. `onText` gets the answer
 * so far while it streams in; HTTP backends do not stream.
 */
export async function askQuestion(
  meetingId: string,
  question: string,
  onText: (text: string) => void
): Promise<MeetingQuestion> {
  const asked = question.trim()
  if (!asked) throw new UserFacingError('Skriv en fråga först')
  if (asking) throw new UserFacingError('Vänta tills förra svaret är klart')
  asking = true
  try {
    const meta = readMeta(meetingId)
    const transcript = readTranscript(meetingId)
    if (!meta || !transcript || transcript.segments.length === 0) {
      throw new UserFacingError('Transkriptet är inte klart än')
    }
    const material = questionMaterial(meta, transcript)
    const history = readQuestions(meetingId)
    const config = getSummaryConfig()
    const answer =
      config.backend === 'http'
        ? await askSummaryProvider(
            questionPrompt(material, history, asked),
            config,
            QUESTION_TIMEOUT_MS
          )
        : await askAgent(
            sessionKey(meetingId, config, material),
            config,
            material,
            history,
            asked,
            onText
          )
    const { markdown, evidence } = readClaims(meetingId, transcript, answer.trim())
    if (!markdown.trim()) {
      // The session saw a question that is not stored; start the next one afresh.
      closeQuestionSession(meetingId)
      throw new UserFacingError('Modellen gav ett tomt svar')
    }
    if (!readMeta(meetingId)) throw new UserFacingError('Mötet finns inte längre')
    return addQuestion(meetingId, asked, markdown, evidence)
  } finally {
    asking = false
  }
}

/** The question as a summary name, cut at a word when it is long. */
export function answerSummaryName(question: string): string {
  const name = question.trim().replace(/\s+/g, ' ')
  if (name.length <= MAX_SUMMARY_NAME) return name
  const cut = name.slice(0, MAX_SUMMARY_NAME)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

/**
 * Store an answer as a new summary, named after its question, and return the
 * question marked with that summary so it is not saved twice.
 */
export function saveAnswerAsSummary(meetingId: string, questionId: string): MeetingQuestion {
  const saved = readQuestions(meetingId).find((q) => q.id === questionId)
  if (!saved) throw new UserFacingError('Frågan finns inte längre')
  const summary = addSummary(meetingId, {
    templateId: ANSWER_TEMPLATE_ID,
    templateName: answerSummaryName(saved.question),
    focus: '',
    evidence: saved.evidence,
    markdown: saved.answer
  })
  return markQuestionSaved(meetingId, questionId, summary.id) ?? saved
}
