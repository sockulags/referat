// Notices when a call starts in Teams, Zoom or a browser by watching which
// apps are using the microphone. Windows keeps that per app in the registry,
// the same data behind its own "microphone in use" indicator, so no meeting
// app has to be asked and nothing leaves the computer.

import { readFile } from 'node:fs/promises'
import { execFile } from 'child_process'
import type { CallSignal } from './calendarCalls'
import type { CallApp } from '../shared/types'

const MIC_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone'
const POLL_MS = 5000
/** Polls in a row a call must last before it counts; skips a quick mic test. */
const POLLS_TO_COUNT = 2

/**
 * The registry keys of apps using the microphone right now, from `reg query
 * /s` output: a key whose last use has a start but no stop yet.
 */
function activeMicrophones(output: string): { key: string; startedAt: number }[] | null {
  const users: { key: string; startedAt: number }[] = []
  for (const block of output.split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).map((line) => line.trim())
    const key = lines.find((line) => line.startsWith('HKEY_'))
    if (!key) continue
    const value = (name: string): bigint | undefined => {
      const line = lines.find((l) => l.startsWith(`${name} `))
      const m = line && /REG_QWORD\s+(0x[0-9a-f]+)/i.exec(line)
      return m ? BigInt(m[1]) : undefined
    }
    const start = value('LastUsedTimeStart')
    const stop = value('LastUsedTimeStop')
    if (
      classifyApp(key) &&
      /LastUsedTime(Start|Stop)\s/.test(block) &&
      (start === undefined || stop === undefined)
    )
      return null
    if (start !== undefined && start > 0n && stop === 0n) {
      // Windows FILETIME is in 100 ns units since 1601.
      users.push({ key, startedAt: Number(start / 10_000n) - 11644473600000 })
    }
  }
  return users
}

export function micUsersFromReg(output: string): string[] {
  return activeMicrophones(output)?.map((u) => u.key) ?? []
}

/** A failed/invalid query must not look like the end of a confirmed call. */
export function callSignalsFromReg(output: string): CallSignal[] | null {
  if (!output.includes('HKEY_CURRENT_USER\\')) return null
  const active = activeMicrophones(output)
  if (!active) return null
  return active.flatMap(({ key, startedAt }) => {
    const app = classifyApp(key)
    return app ? [{ app, startedAt }] : []
  })
}

/** Which meeting app a microphone user is, or null for anything else. */
export function classifyApp(key: string): CallApp | null {
  const k = key.toLowerCase()
  if (k.includes('\\msteams_') || /#(ms-)?teams\.exe$/.test(k)) return 'teams'
  if (/#zoom\.exe$/.test(k)) return 'zoom'
  if (/#(chrome|msedge|firefox|brave|opera|vivaldi)\.exe$/.test(k)) return 'browser'
  return null
}

/**
 * Turns successive snapshots of which meeting apps use the microphone into
 * call starts and ends. A call counts after it has lasted a couple of polls,
 * and once per call: one that starts during a recording is never offered,
 * even after that recording stops.
 */
export class CallTracker {
  private seen = new Map<CallApp, number>()
  private handled = new Set<CallApp>()

  update(active: Set<CallApp>, recording: boolean): { started: CallApp[]; ended: CallApp[] } {
    const started: CallApp[] = []
    const ended: CallApp[] = []
    for (const app of active) {
      const polls = (this.seen.get(app) ?? 0) + 1
      this.seen.set(app, polls)
      if (polls >= POLLS_TO_COUNT && !this.handled.has(app)) {
        this.handled.add(app)
        if (!recording) started.push(app)
      }
    }
    for (const app of [...this.seen.keys()]) {
      if (active.has(app)) continue
      this.seen.delete(app)
      if (this.handled.delete(app)) ended.push(app)
    }
    return { started, ended }
  }

  reset(): void {
    this.seen.clear()
    this.handled.clear()
  }
}

function queryMicUsers(): Promise<CallSignal[] | null> {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', MIC_KEY, '/s'],
      { windowsHide: true, timeout: 4000 },
      (err, stdout) => {
        resolve(err ? null : callSignalsFromReg(stdout))
      }
    )
  })
}

/**
 * Poll the microphone users while `enabled` says so, and report calls that
 * start and end. Windows only; elsewhere it does nothing.
 */
export function watchCalls(opts: {
  fixture?: string
  enabled: () => boolean
  recording: () => boolean
  onSample: (signals: CallSignal[] | null) => void
  onStart: (app: CallApp) => void
  onEnd: (app: CallApp) => void
}): () => void {
  const fixture = opts.fixture
  if (process.platform !== 'win32' && !fixture) return () => {}
  const sample = fixture
    ? () => readFile(fixture, 'utf8').then(callSignalsFromReg, () => null)
    : queryMicUsers
  const tracker = new CallTracker()
  let busy = false
  const timer = setInterval(() => {
    if (busy) return
    if (!opts.enabled()) {
      tracker.reset()
      opts.onSample(null)
      return
    }
    busy = true
    void sample()
      .then((signals) => {
        if (!opts.enabled()) return
        opts.onSample(signals)
        if (!signals) return
        const active = new Set(signals.map((s) => s.app))
        const { started, ended } = tracker.update(active, opts.recording())
        started.forEach(opts.onStart)
        ended.forEach(opts.onEnd)
      })
      .finally(() => {
        busy = false
      })
  }, POLL_MS)
  return () => clearInterval(timer)
}
