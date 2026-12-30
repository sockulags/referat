/* eslint-disable @typescript-eslint/explicit-function-return-type -- Plain JS workers shipped directly to Node. */
// Adapted from dkaraush/tinyasr web/index.html (Apache-2.0). Run the same
// shared-memory SIMD engine in Node workers without relaxing renderer isolation.
import { Worker, workerData, parentPort } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { readFileSync } from 'node:fs'

const now = () => performance.now() / 1000
const spin = 2000
// Keep the work queue and completion counter off the cache line the
// helpers poll for a new step. Only the last helper wakes the caller.
const remaining = 16
const outstanding = 32

// Claim before reading any pointers. The caller cannot start another step
// while any claimed work is outstanding. A late helper may safely take work
// from the new step, and an idle helper never holds up a completed step.
function work(ctl, taskFn) {
  let left = Atomics.sub(ctl, remaining, 1)
  if (left <= 0) return
  const count = ctl[1],
    task = ctl[4],
    ctx = ctl[5]
  let completed = 0
  do {
    taskFn(task, ctx, count - left)
    completed++
    left = Atomics.sub(ctl, remaining, 1)
  } while (left > 0)
  if (Atomics.sub(ctl, outstanding, completed) === completed) Atomics.notify(ctl, outstanding)
}

if (workerData?.helper) {
  const { memory, mod, ctl, top, tls } = workerData
  const x = new WebAssembly.Instance(mod, {
    env: {
      memory,
      now,
      parallel_for() {
        throw new Error('Nested task')
      }
    }
  }).exports
  x.__stack_pointer.value = top
  x.__wasm_init_tls(tls)
  let seen = 0
  parentPort.postMessage(true)
  for (;;) {
    for (let k = 0; Atomics.load(ctl, 0) === seen; k++) if (k > spin) Atomics.wait(ctl, 0, seen)
    seen = Atomics.load(ctl, 0)
    work(ctl, x.tinyasr_web_task)
  }
}

export async function createEngine() {
  const threads = Math.min(4, availableParallelism())
  const memory = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true })
  const ctl = new Int32Array(new SharedArrayBuffer(192))
  const mod = await WebAssembly.compile(readFileSync(new URL('./lab.wasm', import.meta.url)))
  const x = new WebAssembly.Instance(mod, { env: { memory, now, parallel_for: parallelFor } })
    .exports
  function parallelFor(n, task, ctx) {
    ctl[1] = n
    ctl[4] = task
    ctl[5] = ctx
    Atomics.store(ctl, outstanding, n)
    Atomics.store(ctl, remaining, n)
    Atomics.add(ctl, 0, 1)
    Atomics.notify(ctl, 0)
    work(ctl, x.tinyasr_web_task)
    for (let k = 0, left; (left = Atomics.load(ctl, outstanding)) > 0; k++) {
      if (k > spin && Atomics.wait(ctl, outstanding, left, 5000) === 'timed-out')
        throw new Error('TinyASR helper stalled')
    }
  }
  const stack = 1 << 20
  await Promise.all(
    Array.from(
      { length: threads - 1 },
      () =>
        new Promise((resolve, reject) => {
          const helper = new Worker(new URL(import.meta.url), {
            workerData: {
              helper: true,
              mod,
              memory,
              ctl,
              top: x.tinyasr_alloc(stack) + stack,
              tls: x.tinyasr_alloc(x.__tls_size.value)
            }
          })
          helper.once('error', reject)
          helper.once('message', resolve)
        })
    )
  )
  return { x, memory, threads }
}
