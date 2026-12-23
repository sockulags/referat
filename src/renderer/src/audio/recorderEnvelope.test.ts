import { expect, it } from 'vitest'
import { MeetingRecorder } from './recorder'

it('retains the recorded system levels after stop releases the audio nodes', async () => {
  const recorder = new MeetingRecorder()
  Object.assign(recorder, { hasSystemAudio: true, micLevels: [18, 83], systemLevels: [120, 10] })
  await recorder.stop()
  expect(recorder.getEnvelope()).toMatchObject({ mic: [18, 83], system: [120, 10] })
})

it('does not present a missing system track as a silent participant', async () => {
  const recorder = new MeetingRecorder()
  Object.assign(recorder, { micLevels: [85], systemLevels: [0] })
  await recorder.stop()
  expect(recorder.getEnvelope().system).toEqual([])
})
