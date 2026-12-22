import { wordTimes } from './transcriptSpeakers'
import type { MeetingLiveEvent, Transcript, TranscriptSegment } from '../shared/types'
import type { EngineConnection, EngineEvent } from './dictation'

type MeetingConnection = Pick<EngineConnection, 'send' | 'feed'>

/** One recording owns one connection from start to flush. A partial stream
 * can be displayed but must never replace a complete file transcription. */
export class LiveMeeting {
  private readonly segments: TranscriptSegment[] = []
  private ready?: Promise<MeetingConnection | null>
  private failed = false
  private frames = 0
  private closed = false

  constructor(
    readonly id: string,
    private readonly language: string,
    private readonly connect: () => Promise<MeetingConnection>,
    private readonly append: (id: string, segment: TranscriptSegment) => void,
    private readonly notify: (event: MeetingLiveEvent) => void
  ) {}

  private async start(): Promise<MeetingConnection | null> {
    return this.connect()
      .then(async (connection) => {
        if (this.closed) return null
        try {
          const reply = await connection.send('meeting_start', {
            meeting: this.id,
            language: this.language
          })
          if (!reply.started) throw new Error('Mötesläget startade inte')
        } catch {
          this.fail()
          await connection.send('meeting_stop', { meeting: this.id, discard: true })
          return null
        }
        return connection
      })
      .catch(() => {
        this.fail()
        return null
      })
  }

  fail(): void {
    if (this.failed) return
    this.failed = true
    this.notify({ meetingId: this.id, kind: 'failed' })
  }

  event(e: EngineEvent): void {
    if (this.failed || e.meeting !== this.id) return
    if (e.event === 'meeting_failed') this.fail()
    if (e.event === 'meeting_partial' && typeof e.text === 'string') {
      this.notify({ meetingId: this.id, kind: 'partial', text: e.text, behind: Number(e.behind_s) })
    }
    if (e.event !== 'meeting_segment') return
    const { start, end, text } = e
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      start < 0 ||
      end < start ||
      typeof text !== 'string' ||
      !text.trim()
    )
      return this.fail()
    const segment = {
      startSec: start,
      endSec: end,
      timed: true,
      text,
      ...wordTimes(e.word_times, text)
    }
    try {
      this.append(this.id, segment)
      this.segments.push(segment)
      this.notify({ meetingId: this.id, kind: 'segment', segment })
    } catch {
      this.fail()
    }
  }

  async feed(pcm: ArrayBuffer): Promise<void> {
    if (this.closed || this.failed) return
    this.ready ??= this.start()
    const connection = await this.ready
    if (!connection || this.failed || this.closed) return
    try {
      connection.feed(pcm)
      this.frames += pcm.byteLength / 2
    } catch {
      this.fail()
    }
  }

  async finish(expected?: number): Promise<Transcript | undefined> {
    this.closed = true
    const connection = await this.ready
    if (!connection) return
    try {
      if (this.failed || !this.frames || expected !== this.frames) {
        await connection.send('meeting_stop', { meeting: this.id, discard: true })
        return
      }
      const reply = await connection.send('meeting_stop', { meeting: this.id })
      if (
        this.failed ||
        !reply.stopped ||
        !this.segments.length ||
        typeof reply.duration_s !== 'number' ||
        Math.abs(reply.duration_s - this.frames / 16000) > 0.01
      )
        return
      return {
        language: this.language,
        segments: this.segments,
        text: this.segments.map((s) => s.text).join(' ')
      }
    } catch {
      return
    }
  }
}
