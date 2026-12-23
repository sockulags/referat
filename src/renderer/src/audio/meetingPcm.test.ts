import { it, expect } from 'vitest'
import { runInNewContext } from 'node:vm'
import source from './meetingPcm.js?raw'

it('keeps the PCM clock through render blocks, pause, rotation and the last short packet', () => {
  const packets: Array<ArrayBuffer | number | null> = []
  class Processor {
    port: {
      postMessage(data: ArrayBuffer | number | null): void
      onmessage(event: { data: string }): void
    } = {
      postMessage: (data: ArrayBuffer | number | null): void => {
        packets.push(structuredClone(data))
      },
      onmessage: () => {}
    }
  }
  type Worklet = Processor & { process: (inputs: Float32Array[][]) => boolean }
  let node: Worklet
  runInNewContext(source, {
    AudioWorkletProcessor: Processor,
    registerProcessor: (name: string, ctor: new () => Worklet): void => {
      expect(name).toBe('meeting-pcm')
      node = new ctor()
    }
  })
  const command = (data: string): void => node.port.onmessage({ data })
  const render = (blocks: number, level: number): void => {
    for (let i = 0; i < blocks; i++) node.process([[new Float32Array(128).fill(level)]])
  }
  command('resume')
  render(100, 0.5)
  command('pause')
  render(375, 1)
  command('resume')
  command('boundary')
  render(275, 0.5)
  render(1, -2)
  command('stop')
  expect(packets.map((p) => (typeof p === 'number' ? p : (p?.byteLength ?? null)))).toEqual([
    8000,
    266,
    8000,
    8000,
    8000,
    84,
    null
  ])
  function firstSample(packet: (typeof packets)[number] | undefined): number {
    if (!(packet instanceof ArrayBuffer)) throw new Error('Expected a PCM packet')
    return new Int16Array(packet)[0]
  }
  expect(firstSample(packets[0])).toBe(16384)
  expect(firstSample(packets.at(-2))).toBe(-32768)
})
