import { describe, expect, it, vi } from 'vitest'
import { LiveMeeting } from './liveMeeting'
import type { EngineEvent } from './dictation'

const phrase = { event: 'meeting_segment', meeting: 'm', start: 0, end: 1, text: 'Hej' }
function setup(): {
  session: LiveMeeting
  send: ReturnType<typeof vi.fn>
  append: ReturnType<typeof vi.fn>
  notify: ReturnType<typeof vi.fn>
} {
  const append = vi.fn()
  const notify = vi.fn()
  const send = vi.fn(async (cmd: string): Promise<EngineEvent> =>
    cmd === 'meeting_start'
      ? { event: 'ok', started: true }
      : { event: 'ok', stopped: true, duration_s: 2 }
  )
  const session = new LiveMeeting('m', 'sv', async () => ({ feed: vi.fn(), send }), append, notify)
  return { session, send, append, notify }
}

describe('live meeting', () => {
  it('releases the same meeting when the start reply times out', async () => {
    const { session, send } = setup()
    send.mockRejectedValueOnce(Error('timeout'))
    await session.feed(new ArrayBuffer(64000))
    expect(send).toHaveBeenCalledWith('meeting_stop', { meeting: 'm', discard: true })
  })

  it('keeps word intervals through flush so a speaker can change inside a phrase', async () => {
    const { session } = setup()
    await session.feed(new ArrayBuffer(64000))
    session.event({
      ...phrase,
      text: 'Hej igen',
      word_times: [
        [0, 0.4],
        [0.4, 1]
      ]
    })
    expect((await session.finish(32000))?.segments[0].wordTimes).toEqual([
      [0, 0.4],
      [0.4, 1]
    ])
  })
  it('persists only locked speech immediately and waits for the final words', async () => {
    const { session, send, append, notify } = setup()
    await session.feed(new ArrayBuffer(64000))
    session.event({ ...phrase, meeting: 'other' })
    session.event({ event: 'meeting_partial', meeting: 'm', text: 'He', behind_s: 1 })
    expect(notify).toHaveBeenCalledWith({ kind: 'partial', meetingId: 'm', text: 'He', behind: 1 })
    expect(append).not.toHaveBeenCalled()
    session.event(phrase)
    expect(append).toHaveBeenCalledWith('m', {
      startSec: 0,
      endSec: 1,
      timed: true,
      text: 'Hej'
    })
    send.mockImplementationOnce(async () => {
      session.event({ ...phrase, start: 1, end: 2, text: 'då' })
      return { stopped: true, duration_s: 2 }
    })
    expect(await session.finish(32000)).toEqual({
      language: 'sv',
      text: 'Hej då',
      segments: [
        { startSec: 0, endSec: 1, timed: true, text: 'Hej' },
        { startSec: 1, endSec: 2, timed: true, text: 'då' }
      ]
    })
  })

  it.each([
    'engine failed',
    'timeout',
    'lost frames',
    'bad duration',
    'disk full',
    'no speech',
    'worklet failed'
  ])('leaves transcription to the files on %s', async (reason) => {
    const { session, send, append } = setup()
    await session.feed(new ArrayBuffer(64000))
    if (reason === 'disk full')
      append.mockImplementation(() => {
        throw Error()
      })
    if (reason !== 'no speech') session.event(phrase)
    if (reason === 'engine failed') session.event({ event: 'meeting_failed', meeting: 'm' })
    if (reason === 'timeout') send.mockRejectedValueOnce(Error('timeout'))
    if (reason === 'bad duration') send.mockResolvedValueOnce({ stopped: true, duration_s: 1 })
    expect(
      await session.finish(
        reason === 'lost frames' ? 40000 : reason === 'worklet failed' ? undefined : 32000
      )
    ).toBeUndefined()
  })
  it('keeps recording when the installed engine predates meeting mode', async () => {
    const { session, send, notify } = setup()
    send.mockRejectedValueOnce(Error('unknown command'))
    await session.feed(new ArrayBuffer(8000))
    expect(notify).toHaveBeenCalledWith({ kind: 'failed', meetingId: 'm' })
    expect(await session.finish(4000)).toBeUndefined()
  })
})
