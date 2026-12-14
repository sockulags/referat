import { expect, it, vi } from 'vitest'
import { IPC } from './ipc'
import { registerIpcHandlers } from './ipcHandlers'
import { startLiveMeeting, finishLiveMeeting } from './dictationService'
import * as storage from './storage'

const { handle } = vi.hoisted(() => ({ handle: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: { handle }, app: { getPath: () => '' } }))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: true } }))

it('allows live text in the next meeting after the previous recording could not be saved', async () => {
  registerIpcHandlers()
  const finish = handle.mock.calls.find(([channel]) => channel === IPC.finishRecording)?.[1]
  const failure = new Error('ENOSPC')
  const save = vi.spyOn(storage, 'finishRecording').mockRejectedValueOnce(failure)
  try {
    expect(startLiveMeeting('first', 'sv', vi.fn())).toBe(true)
    await expect(finish(null, 'first', 10)).rejects.toBe(failure)
    expect(startLiveMeeting('next', 'sv', vi.fn())).toBe(true)
  } finally {
    save.mockRestore()
    await finishLiveMeeting('first')
    await finishLiveMeeting('next')
  }
})
