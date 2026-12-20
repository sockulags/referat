import { describe, expect, it } from 'vitest'
import { RecordingClock } from './recordingClock'
import { locate } from './meetingAudio'

describe('the recording clock', () => {
  it('ignores startup, multiple pauses and time after stop even with no rendered frames', () => {
    let now = 1000
    const clock = new RecordingClock(() => now)
    now += 3456
    expect(clock.milliseconds).toBe(0)
    clock.resume()
    now += 3210
    clock.pause()
    now += 40000
    clock.pause()
    expect(clock.milliseconds).toBe(3210)
    clock.resume()
    now += 999
    clock.resume()
    now += 1
    clock.pause()
    now += 1500
    expect(clock.milliseconds).toBe(4210)
  })

  it('uses the measured start of a rotated file following a pause', () => {
    let now = 0
    const clock = new RecordingClock(() => now)
    clock.resume()
    now += 300000
    clock.pause()
    now += 55000
    clock.resume()
    now += 245000
    clock.pause()
    const starts = [0, clock.milliseconds / 1000]
    now += 50
    clock.resume()
    now += 2250
    expect(starts).toEqual([0, 545])
    expect(locate(starts, clock.milliseconds / 1000)).toEqual({ index: 1, offset: 2.25 })
  })
})
