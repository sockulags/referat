/* eslint-disable @typescript-eslint/explicit-function-return-type -- standalone Node test */
// Supply mono 16 kHz little-endian float32 audio, e.g. sv:clip.raw en:meeting.raw
import { readFile } from 'node:fs/promises'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import assert from 'node:assert/strict'

const clips = process.argv.slice(2)
assert(clips.length, 'Pass sv:clip.raw or en:clip.raw')
const worker = new Worker(new URL('../../resources/tinyasr/engine.mjs', import.meta.url))
let id = 0
async function ask(request) {
  worker.postMessage({ id: ++id, request })
  const [message] = await once(worker, 'message')
  assert.equal(message.id, id)
  assert(!message.error, message.error)
  return message.reply
}
try {
  console.log(await ask({ type: 'prepare', language: 'auto' }))
  for (const clip of clips) {
    const language = clip.slice(0, 2)
    assert(['sv', 'en'].includes(language) && clip[2] === ':')
    const bytes = await readFile(clip.slice(3))
    assert(bytes.length && bytes.length % 4 === 0 && bytes.length <= 3840000)
    const audio = Uint8Array.from(bytes).buffer
    const phrases = language === 'sv' ? ['nedfallande', 'regnbåge'] : ['GitHub', 'TypeScript']
    const pass = (beam, phrases, more) =>
      ask({ type: 'file', language, audio, beam, score: 1.3, phrases, more })
    const single = await pass(1, [], false)
    const plain = await pass(4, [], false)
    const bias = await pass(4, phrases, false)
    const first = await pass(1, [], true)
    const second = await pass(4, [], true)
    const third = await pass(4, phrases, false)
    assert.deepEqual(first.words, single.words)
    assert.deepEqual(second.words, plain.words)
    assert.deepEqual(third.words, bias.words)
    for (const result of [first, second, third]) {
      assert(result.words.every((w) => w.start >= 0 && w.end >= w.start))
    }
    const time = (...runs) => Math.round(runs.reduce((sum, r) => sum + r.ms, 0))
    console.log(clip, { separateMs: time(single, plain, bias), sharedMs: time(first, second, third) })
  }
} finally {
  await worker.terminate()
}
