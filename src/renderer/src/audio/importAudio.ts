// Lazy-loaded only when a file is chosen. BlobSource reads ranges of the
// selected File. Never decode a whole meeting into an in-memory AudioBuffer.
import {
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  Input,
  MP3,
  MP4,
  Output,
  Quality,
  WAVE,
  WebMOutputFormat
} from 'mediabunny'
import { SEGMENT_SEC } from './recorder'
import type { ImportOptions } from '../../../shared/mediaImport'

function open(file: File): Input {
  const extension = file.name.toLowerCase().match(/\.(wav|mp3|mp4)$/)?.[1]
  if (!file.size || !extension) throw new Error('format')
  const format = extension === 'wav' ? WAVE : extension === 'mp3' ? MP3 : MP4
  return new Input({ formats: [format], source: new BlobSource(file) })
}

export type Inspection = { duration: number } | { error: 'invalid' | 'silent' | 'unsupported' }

export async function inspectFile(file: File, signal: AbortSignal): Promise<Inspection> {
  // A decoder may accept a truncated WAV as a shorter, apparently valid
  // meeting. Check a finalized RIFF length before offering to send it.
  if (/\.wav$/i.test(file.name)) {
    const header = new DataView(await file.slice(0, 12).arrayBuffer())
    if (header.byteLength < 12) return { error: 'invalid' }
    const size = header.getUint32(4, true)
    if (header.getUint32(0) === 0x52494646 && size !== 0xffffffff && size + 8 > file.size) {
      return { error: 'invalid' }
    }
  }
  const input = open(file)
  const dispose = (): void => input.dispose()
  signal.addEventListener('abort', dispose)
  try {
    signal.throwIfAborted()
    const track = await input.getPrimaryAudioTrack()
    if (!track) return { error: 'silent' }
    if (!(await track.canDecode())) return { error: 'unsupported' }
    const first = await track.getFirstTimestampOrNull()
    if (first === null) return { error: 'silent' }
    const duration = (await track.computeDuration()) - first
    return Number.isFinite(duration) && duration > 0 ? { duration } : { error: 'invalid' }
  } finally {
    signal.removeEventListener('abort', dispose)
    dispose()
  }
}

/** Each output starts at zero and carries just audio, with no inherited tags,
 * chapters, cover art or video. At most one compressed segment is buffered. */
function newSegment(start: number): {
  start: number
  output: Output<WebMOutputFormat, BufferTarget>
  source: AudioSampleSource
} {
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() })
  const source = new AudioSampleSource({
    codec: 'opus',
    quality: new Quality({ bitrate: 64000 }),
    transform: { numberOfChannels: 1, sampleRate: 48000 }
  })
  output.addAudioTrack(source)
  return { start, output, source }
}

async function convert(
  input: Input,
  expected: number,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
  write: (start: number, bytes: ArrayBuffer) => Promise<void>
): Promise<number> {
  const track = await input.getPrimaryAudioTrack()
  if (!track) throw new Error('audio')
  let segment = newSegment(0)
  const flush = async (): Promise<void> => {
    await segment.output.finalize()
    signal.throwIfAborted()
    const bytes = segment.output.target.buffer
    if (!bytes) throw new Error('empty')
    await write(segment.start, bytes)
    signal.throwIfAborted()
  }

  let first: number | undefined
  let end = 0
  let progress = 0
  try {
    await segment.output.start()
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        signal.throwIfAborted()
        first ??= sample.timestamp
        const at = sample.timestamp - first
        // Discontinuous timestamps would shift speech relative to playback
        // when a server concatenates the files. Do not silently flatten them.
        if (Math.abs(at - end) > 0.1) throw new Error('timeline')
        if (at - segment.start >= SEGMENT_SEC) {
          await flush()
          segment = newSegment(at)
          await segment.output.start()
        }
        sample.setTimestamp(at - segment.start)
        await segment.source.add(sample)
        end = at + sample.duration
        const percent = Math.min(99, Math.floor((100 * end) / expected))
        if (percent > progress) {
          signal.throwIfAborted()
          progress = percent
          onProgress(percent)
        }
      } finally {
        sample.close()
      }
    }
    if (!end || Math.abs(end - expected) > 0.25) throw new Error('incomplete')
    await flush()
    return end
  } finally {
    if (segment.output.state === 'started') await segment.output.cancel()
  }
}

export async function importAudio(
  file: File,
  duration: number,
  options: ImportOptions,
  signal: AbortSignal,
  onProgress: (percent: number) => void
): Promise<string> {
  signal.throwIfAborted()
  const input = open(file)
  let id: string | undefined
  try {
    const job = await window.api.beginImport(options)
    id = job
    signal.throwIfAborted()
    const end = await convert(input, duration, signal, onProgress, (start, bytes) =>
      window.api.writeImportSegment(job, start, bytes)
    )
    signal.throwIfAborted()
    // Point of publication. Only now may main enqueue the meeting.
    onProgress(100)
    await window.api.finishImport(job, end)
    return job
  } catch (error) {
    if (id) await window.api.cancelImport(id)
    throw error
  } finally {
    input.dispose()
  }
}
