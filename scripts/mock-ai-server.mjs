// Mock OpenAI-compatible server for local development and pipeline testing.
// Serves /v1/audio/transcriptions, /v1/chat/completions and /v1/models, plus
// the diarization server contract at the root path: /health and /diarize.
// Usage: node scripts/mock-ai-server.mjs [port]
import http from 'node:http'

const port = Number(process.argv[2]) || 8000

const transcript = {
  language: 'sv',
  text: 'Vi öppnade mötet med en genomgång av kvartalets rekryteringar. Anna tar fram en ny annonsmall till fredag. Vi beslutade att flytta introduktionsdagen till den femtonde. Frågan om distansarbete bordlades till nästa möte.',
  segments: [
    { start: 0, end: 6, text: 'Vi öppnade mötet med en genomgång av kvartalets rekryteringar.' },
    { start: 6, end: 12, text: 'Anna tar fram en ny annonsmall till fredag.' },
    { start: 12, end: 18, text: 'Vi beslutade att flytta introduktionsdagen till den femtonde.' },
    { start: 18, end: 24, text: 'Frågan om distansarbete bordlades till nästa möte.' }
  ]
}

const protocol = `## Sammanfattning

Mötet gick igenom kvartalets rekryteringar och planeringen inför introduktionsdagen. Diskussionen var kort och beslutsinriktad. [[uppgift|referat|ok|1,3]]

## Beslut

- Introduktionsdagen flyttas till den 15:e. [[beslut|referat|ok|3]]

## Öppna frågor

- Policyn för distansarbete bordlades till nästa möte. [[uppgift|referat|ok|4]]`

// Matches the mock transcript segments, so merged speakers become S1/S2 alternating.
// Embeddings are constant across requests so recognition can be exercised
// end-to-end: name S1 in one meeting, get the suggestion in the next. The app
// ignores them entirely when voice recognition is off.
const diarization = {
  turns: [
    { start: 0, end: 6, speaker: 'S1' },
    { start: 6, end: 12, speaker: 'S2' },
    { start: 12, end: 18, speaker: 'S1' },
    { start: 18, end: 24, speaker: 'S2' }
  ],
  speakers: 2,
  embeddings: {
    S1: [1, 0, 0, 0, 0, 0, 0, 0],
    S2: [0, 1, 0, 0, 0, 0, 0, 0]
  }
}

// What the model answers when asked for action items (see src/main/actionItems.ts).
const actionItems = [{ text: 'Ta fram en ny annonsmall', owner: 'Anna', due: '', sources: [2] }]

/** Whether a chat prompt asks for action items rather than a summary. */
function asksForActionItems(prompt) {
  return prompt.includes('Svara endast med en JSON-lista')
}

/** Automatisk asks the model to name the kind of recording on the first line. */
function summaryAnswer(prompt) {
  if (prompt.startsWith('Skriv om endast det markerade'))
    return 'Vi planerade introduktionsdagen. [[uppgift|referat|ok|3]]'
  if (asksForCorrection(prompt)) return correction(prompt)
  if (asksAQuestion(prompt)) return questionAnswer(prompt)
  if (!prompt.includes('[[typ|form')) return protocol.replace(/ \[\[.*?\]\]/g, '')
  return prompt.includes('Skriv typen på första raden') ? `Typ: Möte med beslut\n\n${protocol}` : protocol
}

/** The AI correction of the transcript, before the summary. */
function asksForCorrection(prompt) {
  return prompt.startsWith('Du rättar en automatisk transkribering')
}

/** Every numbered line back, with one misheard word corrected. */
function correction(prompt) {
  return (prompt.match(/^\[\d+\] .*$/gm) ?? [])
    .map((line) => line.replace('distansarbete', 'distansarbetet'))
    .join('\n')
}

/** A question from the meeting's Fråga tab. */
function asksAQuestion(prompt) {
  return prompt.startsWith('Du svarar på frågor om en inspelning')
}

/** Answers the newest question: about Anna from the transcript, anything else as not mentioned. */
function questionAnswer(prompt) {
  const question = prompt.split('Fråga: ').at(-1) ?? ''
  return question.includes('Anna')
    ? 'Anna tar fram en ny annonsmall till fredag. [[åtagande|referat|ok|2]]'
    : 'Det nämndes inte i inspelningen.'
}

/** The last summary prompt, so the E2E run can check what reached the model. */
let lastPrompt = ''
/** The last question prompt. */
let lastQuestionPrompt = ''
/** The last chat prompt of any kind. */
let lastChatPrompt = ''

let failNextTranscription = false
const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/__fail-next-transcription') {
    failNextTranscription = true
    res.end()
    return
  }
  if (req.url === '/__last-prompt' || req.url === '/__last-question') {
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.end(req.url === '/__last-prompt' ? lastPrompt : lastQuestionPrompt)
    return
  }
  const delay = req.url?.includes('transcriptions')
    ? 3000
    : req.url?.startsWith('/diarize')
      ? 1000
      : req.url?.startsWith('/health')
        ? 0
        : 2000
  console.log(`${new Date().toISOString()} ${req.method} ${req.url}`)

  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    if (req.url?.startsWith('/v1/chat/completions')) {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        lastChatPrompt = body.messages?.map((m) => m.content).join('\n') ?? ''
      } catch {
        lastChatPrompt = ''
      }
      if (asksAQuestion(lastChatPrompt)) {
        lastQuestionPrompt = lastChatPrompt
      } else if (!asksForActionItems(lastChatPrompt) && !asksForCorrection(lastChatPrompt)) {
        lastPrompt = lastChatPrompt
      }
    }
    setTimeout(() => {
      res.setHeader('content-type', 'application/json')
      if (req.url?.startsWith('/v1/models')) {
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-whisper' }, { id: 'mock-llm' }] }))
      } else if (req.url?.startsWith('/v1/audio/transcriptions')) {
        if (failNextTranscription) {
          failNextTranscription = false
          res.statusCode = 503
          res.end(JSON.stringify({ error: 'Temporary interruption' }))
        } else res.end(JSON.stringify(transcript))
      } else if (req.url?.startsWith('/v1/chat/completions')) {
        res.end(
          JSON.stringify({
            id: 'mock',
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: asksForActionItems(lastChatPrompt)
                    ? JSON.stringify(actionItems)
                    : summaryAnswer(lastChatPrompt)
                },
                finish_reason: 'stop'
              }
            ]
          })
        )
      } else if (req.url?.startsWith('/health')) {
        res.end(JSON.stringify({ status: 'ok', model: 'mock-diarization', device: 'cpu' }))
      } else if (req.url?.startsWith('/diarize')) {
        res.end(JSON.stringify(diarization))
      } else {
        res.statusCode = 404
        res.end(JSON.stringify({ error: 'not found' }))
      }
    }, delay)
  })
})

server.listen(port, () => console.log(`mock-ai-server on http://localhost:${port}/v1`))
