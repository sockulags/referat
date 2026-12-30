import pcmModule from './labPcm.js?url&no-inline'

const rate = 16000
export const limitSeconds = 60
const limit = rate * limitSeconds

// Keep just one mono buffer. Replay and WASM both consume these samples.
export async function readClip(
  file: File,
  signal: AbortSignal
): Promise<Float32Array<ArrayBuffer>> {
  if (file.size > 32 * 1024 * 1024) throw new Error('size')
  const { inspectFile } = await import('../audio/importAudio')
  const info = await inspectFile(file, signal)
  if ('error' in info || info.duration > limitSeconds) throw new Error('duration')
  signal.throwIfAborted()
  const ctx = new OfflineAudioContext(1, 1, rate)
  const decoded = await ctx.decodeAudioData(await file.arrayBuffer())
  if (!decoded.length || decoded.length > limit) throw new Error('duration')
  const pcm = new Float32Array(decoded.length)
  for (let i = 0; i < decoded.numberOfChannels; i++) {
    const channel = decoded.getChannelData(i)
    for (let j = 0; j < pcm.length; j++) pcm[j] += channel[j] / decoded.numberOfChannels
  }
  return pcm
}

export type Recorder = { stop: () => void; cancel: () => void }

export async function microphone(
  id: string | undefined,
  signal: AbortSignal,
  onLevel: (seconds: number, level: number, chunk: ArrayBuffer) => void,
  complete: (audio: Float32Array<ArrayBuffer>) => void,
  failed: () => void
): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: id ? { ideal: id } : undefined,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    }
  })
  let ctx: AudioContext | undefined
  let node: AudioWorkletNode | undefined
  let closed = false
  let timer: number | undefined
  function cancel(): void {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', cancel)
    clearTimeout(timer)
    node?.port.close()
    node?.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    void ctx?.close()
  }
  function fail(): void {
    if (closed) return
    cancel()
    failed()
  }
  function stop(): void {
    if (closed) return
    clearTimeout(timer)
    node?.port.postMessage('stop')
    timer = window.setTimeout(fail, 2000)
  }
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel, { once: true })
    ctx = new AudioContext({ sampleRate: 48000 })
    await ctx.audioWorklet.addModule(pcmModule)
    signal.throwIfAborted()
    const samples = new Float32Array(limit)
    let offset = 0
    node = new AudioWorkletNode(ctx, 'lab-pcm', {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit'
    })
    node.onprocessorerror = fail
    node.port.onmessage = ({ data }: MessageEvent<ArrayBuffer | null>) => {
      if (closed) return
      if (data) {
        const from = offset
        let max = 0
        for (const v of new Float32Array(data)) {
          samples[offset++] = v
          max = Math.max(max, Math.min(1, Math.abs(v)))
          if (offset === limit) break
        }
        onLevel(offset / rate, Math.sqrt(max), samples.slice(from, offset).buffer)
      }
      if (!data || offset === limit) {
        cancel()
        if (offset) complete(samples.slice(0, offset))
        else failed()
      }
    }
    stream.getAudioTracks()[0].onended = fail
    ctx.createMediaStreamSource(stream).connect(node)
    await ctx.resume()
    signal.throwIfAborted()
    node.port.postMessage('resume')
    timer = window.setTimeout(stop, limitSeconds * 1000)
    return { stop, cancel }
  } catch (error) {
    cancel()
    throw error
  }
}
