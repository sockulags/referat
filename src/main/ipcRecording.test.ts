import { beforeAll, expect, it, vi } from 'vitest'
import { IPC } from './ipc'
import { registerIpcHandlers } from './ipcHandlers'
import * as dictationService from './dictationService'
import * as pipeline from './pipeline'
import * as storage from './storage'

const { startLiveMeeting, finishLiveMeeting } = dictationService

const { handle } = vi.hoisted(() => ({ handle: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: { handle }, app: { getPath: () => '' } }))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: true } }))

let finish: (...args: unknown[]) => Promise<void>
beforeAll(() => {
  registerIpcHandlers()
  finish = handle.mock.calls.find(([channel]) => channel === IPC.finishRecording)?.[1]
})

it('allows live text in the next meeting after the previous recording could not be saved', async () => {
  const failure = new Error('ENOSPC')
  const save = vi.spyOn(storage, 'finishRecording').mockRejectedValueOnce(failure)
  try {
    expect(startLiveMeeting('first', 'sv', vi.fn())).toBe(true)
    await expect(finish(null, 'first', 10, [0])).rejects.toBe(failure)
    expect(startLiveMeeting('next', 'sv', vi.fn())).toBe(true)
  } finally {
    save.mockRestore()
    await finishLiveMeeting('first')
    await finishLiveMeeting('next')
  }
})

it.each([
  { files: 2, shared: true },
  { files: 3, shared: false }
])(
  'plays a live transcript on its own file starts only when they match $files files',
  async ({ files, shared }) => {
    const transcript = { language: 'sv', text: 'Hej', segments: [] }
    const live = { frames: 16000, segmentStartsSec: [0, 600.2] }
    const save = vi.spyOn(storage, 'finishRecording').mockResolvedValue()
    const update = vi.spyOn(storage, 'updateMeta').mockReturnValue(null as never)
    const spies = [
      save,
      update,
      vi.spyOn(storage, 'audioSegmentPaths').mockReturnValue(Array(files).fill('a.webm')),
      vi.spyOn(dictationService, 'finishLiveMeeting').mockResolvedValue(transcript)
    ]
    const enqueue = vi.spyOn(pipeline, 'enqueue').mockReturnValue()
    try {
      await finish(null, 'm', 700, [0, 600], live)
      expect(save).toHaveBeenCalledWith('m', 700, [0, 600])
      expect(enqueue).toHaveBeenCalledWith('m', 'full', undefined, transcript)
      if (shared) {
        expect(update).toHaveBeenCalledWith('m', { recordingStartsSec: [0, 600.2] })
        expect(transcript).toHaveProperty('segmentStartsSec', [0, 600.2])
      } else {
        expect(update).not.toHaveBeenCalled()
        expect(transcript).not.toHaveProperty('segmentStartsSec')
      }
    } finally {
      for (const spy of [...spies, enqueue]) spy.mockRestore()
    }
  }
)
