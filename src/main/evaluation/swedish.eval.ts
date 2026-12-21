// Explicit, synthetic-only evaluation. No access to app settings or meetings.
import { it, vi } from 'vitest'
import { examples } from './swedish'
import { commitments, score, statements, type Prediction } from './score'
import { numberedTranscript, readClaims, SOURCE_INSTRUCTIONS } from '../evidence'
import { askSummaryProvider, summarize } from '../providers/summary'
import { ACTION_ITEMS_PROMPT, meetingDateText, parseActionItems } from '../actionItems'
import { questionMaterial, questionPrompt } from '../questions'
import { builtInTemplates, PROTOCOL_TEMPLATE_ID } from '../summaryTemplates'
import type { SummaryConfig } from '../settings'

// Claude on Windows finds its installed component via LOCALAPPDATA.
vi.mock('electron', () => ({
  app: {
    getPath: () => {
      throw new Error('No user data in evaluations')
    }
  }
}))

function configFromEnv(): SummaryConfig {
  const {
    SV_BACKEND: backend,
    SV_MODEL: model = '',
    SV_URL: baseUrl = '',
    SV_KEY: apiKey = ''
  } = process.env
  if (
    backend !== 'openai-compatible' &&
    backend !== 'anthropic' &&
    backend !== 'codex' &&
    backend !== 'claude'
  )
    throw new Error('Choose SV_BACKEND explicitly. See docs/kallor.md.')
  const http = backend === 'openai-compatible' || backend === 'anthropic'
  if (http && (!baseUrl || !model)) throw new Error('Specify SV_URL and SV_MODEL for HTTP')
  return {
    backend: http ? 'http' : backend,
    apiFlavor: backend === 'anthropic' ? 'anthropic' : 'openai-compatible',
    baseUrl,
    model,
    apiKey
  }
}

const config = configFromEnv()
const template = builtInTemplates().find((t) => t.id === PROTOCOL_TEMPLATE_ID)!
for (const example of examples) {
  const { meta, transcript: t } = example
  if (process.env.SV_CASE && process.env.SV_CASE !== meta.id) continue
  const input = numberedTranscript(t)
  const tasks = ['minutes', 'actions', ...example.questions.map((_, i) => i)] as const
  for (const key of tasks) {
    const q = typeof key === 'number' ? example.questions[key] : null
    const task = typeof key === 'number' ? 'answer' : key
    it(meta.id + ' / ' + (q?.ask ?? task), async () => {
      const start = performance.now()
      const cpu = process.cpuUsage()
      let actual: Prediction[]
      if (task === 'actions') {
        const answer = await summarize(input, config, {
          promptTemplate: ACTION_ITEMS_PROMPT.replace(
            '{{mötesdatum}}',
            meetingDateText(meta.createdAt)
          )
        })
        actual = commitments(parseActionItems(answer, meta.id, t))
      } else {
        const answer = q
          ? await askSummaryProvider(
              questionPrompt(questionMaterial(meta, t), [], q.ask),
              config,
              300_000
            )
          : await summarize(input, config, {
              agenda: example.agenda,
              promptTemplate: SOURCE_INSTRUCTIONS + '\n\n' + template.promptTemplate
            })
        if (!answer.trim()) throw new Error('Empty answer')
        actual = statements(readClaims(meta.id, t, answer))
      }
      const elapsed = process.cpuUsage(cpu)
      const expected = task === 'answer' ? (q?.answer ? [q.answer] : []) : example[task]
      console.log(
        JSON.stringify({
          backend: process.env.SV_BACKEND,
          model: config.model,
          meeting: meta.id,
          task,
          question: q?.ask,
          ms: Math.round(performance.now() - start),
          clientCpuMs: Math.round((elapsed.system + elapsed.user) / 1000),
          inputChars: input.length,
          agendaChars: task === 'minutes' ? (example.agenda?.length ?? 0) : 0,
          ...score(t, expected, actual, task),
          actual
        })
      )
    })
  }
}
