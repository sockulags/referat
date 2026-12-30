import { passes, type Request, type ResponseMessage } from './comparison'

interface Engine {
  memory: WebAssembly.Memory
  buffer(kind: number, length: number): number
  audio(frames: number): number
  load(): number
  decode(swedish: number, beam: number, score: number): number
  output(): number
}

function send(message: ResponseMessage): void {
  self.postMessage(message)
}

async function read(url: string, compressed = false): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error('Missing local asset')
  if (!compressed) return response.arrayBuffer()
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

async function compare(job: Request): Promise<void> {
  const { instance } = await WebAssembly.instantiate(await read(job.wasm))
  const engine = instance.exports as unknown as Engine
  function fill(kind: number, bytes: Uint8Array): void {
    const ptr = engine.buffer(kind, bytes.length)
    new Uint8Array(engine.memory.buffer, ptr, bytes.length).set(bytes)
  }
  fill(0, new Uint8Array(await read(job.model, true)))
  fill(1, new Uint8Array(await read(job.vad, true)))
  if (!engine.load()) throw new Error('Invalid local model')
  const pcm = engine.audio(job.audio.length)
  new Float32Array(engine.memory.buffer, pcm, job.audio.length).set(job.audio)
  send({ type: 'ready' })
  for (const pass of passes(job.phrases)) {
    fill(2, new TextEncoder().encode(pass.phrases.join('\n')))
    const start = performance.now()
    const size = engine.decode(Number(job.language === 'sv'), pass.beam, job.score)
    const ms = performance.now() - start
    if (size < 0) throw new Error('Decoding failed')
    const text = new TextDecoder().decode(
      new Uint8Array(engine.memory.buffer, engine.output(), size)
    )
    send({ type: 'result', result: { ...pass, text, ms } })
  }
  send({ type: 'done' })
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  void compare(data).catch(() => send({ type: 'error' }))
}
