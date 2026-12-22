// The renderer only sends encoded audio. No path, video or source metadata
// crosses IPC. A staged directory is outside the meeting id namespace until
// one atomic rename. Interrupted conversions must never reach recoverPipeline.
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { MeetingMeta } from '../shared/types'
import { importRoutes, type ImportOptions } from '../shared/mediaImport'
import { getProject } from './projects'
import { getSettings } from './settings'
import { audioFileName, generateMeetingId, meetingsDir } from './storage'
import { writeJsonAtomic } from './jsonFile'

const schema = z.object({
  title: z.string().trim().min(1).max(200),
  createdAt: z.iso.datetime(),
  templateId: z.string().min(1),
  projectId: z.string(),
  routes: z.string()
})

interface Pending {
  folder: string
  options: ImportOptions
  starts: number[]
  writing?: Promise<void>
}

const pending = new Map<string, Pending>()

export function routesHash(routes = importRoutes(getSettings())): string {
  return createHash('sha256').update(routes).digest('hex')
}

function checkOptions(options: ImportOptions): void {
  const current = getSettings()
  if (
    options.routes !== importRoutes(current) ||
    !current.summary.templates.some((t) => t.id === options.templateId) ||
    (options.projectId && !getProject(options.projectId))
  )
    throw new Error('Inställningarna har ändrats.')
}

export function beginImport(input: ImportOptions): string {
  const options = schema.parse(input)
  checkOptions(options)
  const id = generateMeetingId()
  const folder = join(meetingsDir(), '.import-' + id)
  mkdirSync(folder)
  pending.set(id, { folder, options, starts: [] })
  return id
}

function segment(folder: string, index: number): string {
  return join(folder, audioFileName(index))
}

export async function writeImportSegment(
  id: string,
  startSec: number,
  data: ArrayBuffer
): Promise<void> {
  const job = pending.get(id)
  if (
    !job ||
    job.writing ||
    !Number.isFinite(startSec) ||
    (job.starts.length ? startSec <= job.starts[job.starts.length - 1] : startSec !== 0) ||
    !(data instanceof ArrayBuffer) ||
    data.byteLength < 4 ||
    data.byteLength > 25_000_000 ||
    new DataView(data).getUint32(0) !== 0x1a45dfa3
  )
    throw new Error('Ogiltig ljuddel.')
  job.writing = writeFile(segment(job.folder, job.starts.length), new Uint8Array(data), {
    flag: 'wx'
  })
  try {
    await job.writing
    job.starts.push(startSec)
  } finally {
    job.writing = undefined
  }
}

export function finishImport(id: string, durationSec: number): void {
  const job = pending.get(id)
  if (
    !job ||
    job.writing ||
    !job.starts.length ||
    !Number.isFinite(durationSec) ||
    durationSec <= job.starts[job.starts.length - 1] ||
    job.starts.some((_, i) => !statSync(segment(job.folder, i)).size)
  )
    throw new Error('Ljudet är ofullständigt.')
  const { options, starts, folder } = job
  checkOptions(options)
  const { title, createdAt, projectId, templateId, routes } = options
  const meta: MeetingMeta = {
    id,
    title,
    createdAt,
    templateId,
    ...(projectId ? { projectId } : {}),
    status: 'recorded',
    durationSec,
    recordingStartsSec: starts,
    imported: { routesHash: routesHash(routes) }
  }
  writeJsonAtomic(join(folder, 'meta.json'), meta)
  renameSync(folder, join(meetingsDir(), id))
  pending.delete(id)
}

export async function cancelImport(id: string): Promise<void> {
  const job = pending.get(id)
  if (!job) return
  pending.delete(id)
  await job.writing?.catch(() => undefined)
  rmSync(job.folder, { recursive: true, force: true })
}

/** Only at startup, before a renderer can start another conversion. */
export function clearInterruptedImports(): void {
  const dir = meetingsDir()
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && /^\.import-\d{14}-[a-z0-9]{1,12}$/.test(entry.name)) {
      try {
        rmSync(join(dir, entry.name), { recursive: true, force: true })
      } catch {
        // A locked file must not prevent startup. Retry at the next launch.
        console.warn('Kunde inte rensa en avbruten import.')
      }
    }
  }
}
