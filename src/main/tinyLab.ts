import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { LabReply, LabRequest } from '../shared/lab'

let engine: Worker | undefined
let serial = 0
type Pending = {
  resolve: (value: LabReply) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}
const pending = new Map<number, Pending>()

export function disposeLab(): void {
  const active = engine
  engine = undefined
  for (const job of pending.values()) {
    clearTimeout(job.timer)
    job.reject(new Error('TinyASR stopped'))
  }
  pending.clear()
  void active?.terminate()
}

function create(): Worker {
  const path = join(__dirname, '../../resources/tinyasr/engine.mjs').replace(
    /app\.asar([\\/])/,
    'app.asar.unpacked$1'
  )
  const worker = new Worker(path)
  function stop(): void {
    if (engine === worker) disposeLab()
  }
  worker.once('exit', stop)
  worker.once('error', stop)
  worker.once('messageerror', stop)
  worker.on('message', ({ id, reply, error }) => {
    const job = pending.get(id)
    if (!job || worker !== engine) return
    clearTimeout(job.timer)
    pending.delete(id)
    if (error) job.reject(new Error('TinyASR failed'))
    else job.resolve(reply)
  })
  return worker
}

function valid(q: LabRequest): boolean {
  const language = (value: unknown): boolean => value === 'sv' || value === 'en'
  const audio = (data: ArrayBuffer, limit: number): boolean =>
    data instanceof ArrayBuffer &&
    data.byteLength > 0 &&
    data.byteLength <= limit * 4 &&
    data.byteLength % 4 === 0
  switch (q.type) {
    case 'prepare':
      return q.language === 'auto' || language(q.language)
    case 'start':
      return (q.language === 'auto' || language(q.language)) && language(q.initial)
    case 'chunk':
      return audio(q.audio, 640)
    case 'detect':
      return audio(q.audio, 960000)
    case 'file':
      return (
        language(q.language) &&
        audio(q.audio, 960000) &&
        typeof q.more === 'boolean' &&
        (q.beam === 1 || q.beam === 4) &&
        Number.isFinite(q.score) &&
        q.score >= 0.5 &&
        q.score <= 3 &&
        Array.isArray(q.phrases) &&
        q.phrases.length <= 32 &&
        q.phrases.every((p) => typeof p === 'string' && p.length <= 80 && !/[\n\r\0]/.test(p))
      )
    case 'finish':
    case 'close':
      return true
    default:
      return false
  }
}

export async function tinyLab(request: LabRequest): Promise<LabReply> {
  if (request.type === 'dispose') {
    disposeLab()
    return { threads: 0 }
  }
  if (!valid(request) || pending.size >= 1600) throw new Error('Invalid TinyASR request')
  const worker = (engine ??= create())
  const id = ++serial
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (engine === worker) disposeLab()
    }, 120000)
    pending.set(id, { resolve, reject, timer })
    worker.postMessage({ id, request }, 'audio' in request ? [request.audio] : [])
  })
}
