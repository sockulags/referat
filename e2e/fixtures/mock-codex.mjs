// A stand-in for `codex` in the E2E run, reached through REFERAT_CODEX_PATH
// and codex.cmd beside it. It speaks the part of the app-server protocol
// referat uses and describes it with `app-server generate-json-schema`, so the
// whole Codex path runs without a real Codex or a login.
/* eslint-disable @typescript-eslint/explicit-function-return-type */
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

const VERSION = '0.166.0'
const args = process.argv.slice(2)

const requests = {
  initialize: ['clientInfo', 'capabilities'],
  'thread/start': [
    'cwd',
    'model',
    'approvalPolicy',
    'sandbox',
    'ephemeral',
    'developerInstructions',
    'config'
  ],
  'turn/start': ['threadId', 'input', 'effort', 'approvalPolicy', 'sandboxPolicy'],
  'account/read': ['refreshToken'],
  'model/list': []
}
const notifications = ['item/agentMessage/delta', 'item/completed', 'turn/completed', 'error']

function writeSchema(dir) {
  const definitions = {}
  const variant = (method, ref) => ({
    type: 'object',
    properties: { method: { type: 'string', enum: [method] }, params: ref },
    title: method
  })
  const clientRequests = Object.entries(requests).map(([method, fields]) => {
    const name = `${method.replace(/\W/g, '_')}Params`
    definitions[name] = {
      type: 'object',
      properties: Object.fromEntries(fields.map((f) => [f, {}]))
    }
    return variant(method, { $ref: `#/definitions/${name}` })
  })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'ClientRequest.json'),
    JSON.stringify({ oneOf: clientRequests, definitions })
  )
  fs.writeFileSync(
    path.join(dir, 'ServerNotification.json'),
    JSON.stringify({ oneOf: notifications.map((m) => variant(m, { type: 'object' })) })
  )
}

function appServer() {
  const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
  const notify = (method, params) => send({ method, params })
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params } = JSON.parse(line)
    switch (method) {
      case 'initialize':
        return send({ id, result: { userAgent: `codex_cli_rs/${VERSION} (mock)` } })
      case 'account/read':
        return send({
          id,
          result: {
            account: { type: 'chatgpt', email: 'test@example.com', planType: 'plus' },
            requiresOpenaiAuth: true
          }
        })
      case 'model/list':
        return send({
          id,
          result: {
            data: [
              {
                model: 'gpt-5-codex',
                isDefault: true,
                supportedReasoningEfforts: [{ reasoningEffort: 'high' }]
              },
              { model: 'gpt-5', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }
            ],
            nextCursor: null
          }
        })
      case 'thread/start':
        return send({ id, result: { thread: { id: 'thread-1' } } })
      case 'turn/start': {
        send({ id, result: { turn: { id: 'turn-1', status: 'inProgress' } } })
        const threadId = params.threadId
        notify('item/agentMessage/delta', { threadId, turnId: 'turn-1', itemId: 'a', delta: 'OK' })
        notify('item/completed', {
          threadId,
          turnId: 'turn-1',
          item: { type: 'agentMessage', text: 'OK' }
        })
        return notify('turn/completed', { threadId, turn: { id: 'turn-1', status: 'completed' } })
      }
      default:
        if (id !== undefined) send({ id, error: { code: -32601, message: `mock: ${method}` } })
    }
  })
}

if (args[0] === 'app-server' && args[1] === 'generate-json-schema') {
  writeSchema(args[args.indexOf('--out') + 1])
} else if (args[0] === 'app-server') {
  appServer()
} else {
  console.error(`mock codex: unsupported arguments ${args.join(' ')}`)
  process.exit(2)
}
