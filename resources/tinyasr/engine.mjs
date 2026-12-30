/* eslint-disable @typescript-eslint/explicit-function-return-type -- Plain JS workers shipped directly to Node. */
// Dedicated worker. Only fixed assets next to this module can be loaded.
// No audio or transcript is written to disk.
import { parentPort } from 'node:worker_threads'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createEngine } from './pool.mjs'

const { x, memory, threads } = await createEngine()
const models = new Map()
const asset = (name) =>
  gunzipSync(readFileSync(new URL('./models/' + name + '.gz', import.meta.url)))
const vad = asset('silero_vad.onnx')
const para = asset('tinypar.tpar')
const max = 60 * 16000
const pcm = x.tinyasr_alloc(max * 4)
const decoder = new TextDecoder()
function text(ptr) {
  if (!ptr) return ''
  const bytes = new Uint8Array(memory.buffer)
  const end = bytes.indexOf(0, ptr)
  return decoder.decode(bytes.slice(ptr, end))
}
function withBytes(bytes, fn) {
  const p = x.tinyasr_alloc(bytes.length)
  try {
    new Uint8Array(memory.buffer, p, bytes.length).set(bytes)
    return fn(p, bytes.length)
  } finally {
    x.tinyasr_dealloc(p, bytes.length)
  }
}
const cstr = (s, fn) => withBytes(Buffer.from(s + '\0'), fn)
function model(lang) {
  if (!models.has(lang)) {
    const bytes = asset(lang === 'en' ? 'en-ru-uk.tzf' : 'nl-sv-no-da-is-af.tzf')
    const m = withBytes(bytes, (a, b) => withBytes(vad, (v, n) => x.tinyasr_load(a, b, v, n, 0, 0)))
    if (!m) throw new Error('Model load failed')
    withBytes(para, (p, n) => x.tinyasr_set_para(m, p, n, 0, 0))
    x.tinyasr_set_parallel_for(m, x.tinyasr_web_parallel_for(), 0, threads)
    models.set(lang, m)
  }
  return models.get(lang)
}
let lid
function loadId() {
  if (!lid) {
    lid = withBytes(asset('tinylid.bin'), (p, n) => x.tinylid_load(p, n))
    if (!lid) throw new Error('TinyLID load failed')
    withBytes(vad, (p, n) => x.tinylid_set_vad(lid, p, n))
    x.tinylid_set_parallel_for(lid, x.tinyasr_web_parallel_for(), 0, threads)
  }
}
function detect(n) {
  loadId()
  const out = x.tinyasr_alloc(36)
  try {
    const code = cstr('sv,en', (p) => x.tinylid_detect(lid, pcm, n, p, out, 32, out + 32))
    if (code !== 1) return null
    const language = text(out)
    const confidence = new Float32Array(memory.buffer, out + 32, 1)[0]
    return { language, confidence }
  } finally {
    x.tinyasr_dealloc(out, 36)
  }
}
function decode(lang, n, beam, phrases, score) {
  const m = model(lang)
  const start = performance.now()
  const f = cstr(lang, (p) => x.tinyasr_file_new(m, p, beam, 0, 0))
  if (!f) throw new Error('Invalid language')
  const words = []
  function drain() {
    for (let p; (p = x.tinyasr_file_next(f));) words.push(...JSON.parse(text(p)))
  }
  try {
    if (beam === 4 && phrases.length)
      cstr(phrases.join('\n'), (p) => x.referat_phrases(f, p, score))
    // Same 5 s chunks, draining and final flush as upstream.
    for (let off = 0; off < n; off += 80000) {
      x.tinyasr_file_push(f, pcm + off * 4, Math.min(80000, n - off))
      drain()
    }
    x.tinyasr_file_finish(f)
    drain()
  } finally {
    x.tinyasr_file_free(f)
  }
  return { words, ms: performance.now() - start }
}

let live
function end() {
  x.referat_share_encodings(0)
  if (live) x.tinyasr_session_free(live.ptr)
  live = null
  new Uint8Array(memory.buffer, pcm, max * 4).fill(0)
}
function start(language, auto) {
  const m = model(language)
  const ptr = cstr(language, (p) => x.tinyasr_session_new(m, p, x.tinyasr_clock(), 1, 0, 0, 0))
  if (!ptr) throw new Error('Invalid session')
  live = { ptr, language, auto, count: 0, step: 0, committed: [], partial: [], detection: null }
}
function update(ptr) {
  for (const event of JSON.parse(text(ptr))) {
    if (event.type === 'commit') {
      live.committed.push(...event.words)
      live.partial = []
    }
    if (event.type === 'replace') {
      live.committed = event.words
      live.partial = []
    }
    if (event.type === 'partial') live.partial = [...event.open, ...event.tail]
  }
}

function stream(samples, final) {
  if (!live) throw new Error('No active recording')
  if (samples?.length) {
    const from = live.count
    live.count += samples.length
    if (live.count > max) throw new Error('Recording limit')
    new Float32Array(memory.buffer, pcm + 4 * from, samples.length).set(samples)
    update(x.tinyasr_session_push(live.ptr, pcm + 4 * from, samples.length))
  }
  if (live.auto && (final || live.count >= 16000 * [1, 2, 5, 10, 20][live.step])) {
    const prediction = detect(live.count)
    const threshold = final ? 0.1 : [0.85, 0.75, 0.6, 0.6, 0.6][live.step++]
    if (prediction && prediction.confidence >= threshold) {
      if (prediction.language !== live.language) {
        const { count, step } = live
        x.tinyasr_session_free(live.ptr)
        live = null
        start(prediction.language, true)
        live.count = count
        live.step = step
        for (let off = 0; off < count; off += 640)
          update(x.tinyasr_session_push(live.ptr, pcm + 4 * off, Math.min(640, count - off)))
      }
      live.detection = prediction
      if (prediction.confidence >= 0.9) live.auto = false
    }
  }
  if (final) update(x.tinyasr_session_finish(live.ptr))
  const data = {
    words: [...live.committed, ...live.partial],
    language: live.language,
    detection: live.detection
  }
  if (final) end()
  return data
}

function run(q) {
  if (q.type === 'close') {
    end()
    return {}
  }
  if (q.type === 'chunk') return stream(new Float32Array(q.audio), false)
  if (q.type === 'finish') return stream(null, true)
  if (q.type === 'prepare' || q.type === 'start') {
    end()
    if (q.language === 'auto') {
      loadId()
      model('sv')
      model('en')
    } else model(q.language)
    if (q.type === 'start')
      start(q.language === 'auto' ? q.initial : q.language, q.language === 'auto')
    return {}
  }
  const samples = new Float32Array(q.audio)
  if (live || samples.length > max || !samples.length) throw new Error('Invalid clip')
  new Float32Array(memory.buffer, pcm, samples.length).set(samples)
  try {
    if (q.type === 'detect') return { detection: detect(samples.length) }
    // Only the passes of this comparison can share acoustic features.
    if (q.beam === 1) x.referat_share_encodings(q.more ? 1 : 0)
    const result = decode(q.language, samples.length, q.beam, q.phrases, q.score)
    if (!q.more) x.referat_share_encodings(0)
    return result
  } finally {
    new Uint8Array(memory.buffer, pcm, samples.byteLength).fill(0)
  }
}

parentPort.on('message', ({ id, request }) => {
  try {
    parentPort.postMessage({ id, reply: { threads, ...run(request) } })
  } catch (e) {
    end()
    parentPort.postMessage({ id, error: e.message })
  }
})
