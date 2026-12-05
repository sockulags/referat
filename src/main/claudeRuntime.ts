// The Claude Code program the Agent SDK runs. It is not part of the installer
// (335 MB): referat downloads exactly the build the SDK version was released
// with, the first time the user picks Claude, and checks it against the
// integrity hash npm published for it. The version follows the SDK in
// package.json, so the summary never depends on a Claude Code the user
// happened to install.

import { createHash } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { componentsRoot, extractZip } from './localAiComponents'

/** Must equal the installed @anthropic-ai/claude-agent-sdk (a test checks it). */
export const CLAUDE_RUNTIME_VERSION = '0.3.316'
export const CLAUDE_RUNTIME_PACKAGE = '@anthropic-ai/claude-agent-sdk-win32-x64'
/** npm's integrity for the package tarball, from package-lock.json. */
export const CLAUDE_RUNTIME_INTEGRITY =
  'sha512-FzQA1zHbYJTtLR9nn1McwkGYeiEmroTmYjIg7xZqo5eweJ8U/DESZKR/QdfF04MXe2DF23oLL8WHjEa+WxbGQw=='
const REGISTRY = 'https://registry.npmjs.org'
/** A download that receives nothing for this long is given up. */
const STALL_MS = 60_000

export function claudeRuntimeUrl(): string {
  const name = CLAUDE_RUNTIME_PACKAGE.split('/')[1]
  return `${REGISTRY}/${CLAUDE_RUNTIME_PACKAGE}/-/${name}-${CLAUDE_RUNTIME_VERSION}.tgz`
}

function runtimeDir(): string {
  return join(componentsRoot(), `claude-${CLAUDE_RUNTIME_VERSION}`)
}

/** Where the program is, whether or not it has been downloaded. */
export function claudeExecutablePath(): string {
  return join(runtimeDir(), 'claude.exe')
}

export function isClaudeRuntimeInstalled(): boolean {
  return process.platform === 'win32' && existsSync(claudeExecutablePath())
}

/** Whether a file's bytes match an npm integrity string ("sha512-<base64>"). */
export function matchesIntegrity(digestBase64: string, integrity: string): boolean {
  return integrity === `sha512-${digestBase64}`
}

/** The program of an earlier SDK version, 335 MB that nothing uses any more. */
async function removeOtherVersions(root: string): Promise<void> {
  const current = `claude-${CLAUDE_RUNTIME_VERSION}`
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      /^claude-\d+\.\d+\.\d+$/.test(entry.name) &&
      entry.name !== current
    ) {
      await rm(join(root, entry.name), { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

let installing: Promise<void> | null = null

/**
 * Download, verify and unpack the program. Concurrent calls share one
 * download; a failure leaves nothing behind.
 */
export function installClaudeRuntime(onProgress?: (fraction: number) => void): Promise<void> {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('Claude via referat stöds bara på Windows'))
  }
  if (isClaudeRuntimeInstalled()) return Promise.resolve()
  installing ??= fetchRuntime(onProgress).finally(() => {
    installing = null
  })
  return installing
}

async function fetchRuntime(onProgress?: (fraction: number) => void): Promise<void> {
  const root = componentsRoot()
  await mkdir(root, { recursive: true })
  const stamp = Date.now()
  const archive = join(root, `claude-${stamp}.tgz`)
  const staging = join(root, `claude-${stamp}.staging`)
  try {
    const abort = new AbortController()
    let stall = setTimeout(() => abort.abort(), STALL_MS)
    const response = await fetch(claudeRuntimeUrl(), { signal: abort.signal })
    if (new URL(response.url).hostname !== 'registry.npmjs.org') {
      throw new Error(`Nedladdningen omdirigerades till ${new URL(response.url).hostname}`)
    }
    if (!response.ok || !response.body) {
      throw new Error(`Nedladdningen misslyckades: HTTP ${response.status}`)
    }
    const total = Number(response.headers.get('content-length') || 0)
    const hash = createHash('sha512')
    let received = 0
    const source = Readable.fromWeb(response.body as import('stream/web').ReadableStream)
    source.on('data', (chunk: Buffer) => {
      hash.update(chunk)
      received += chunk.length
      clearTimeout(stall)
      stall = setTimeout(() => abort.abort(), STALL_MS)
      if (total > 0) onProgress?.(received / total)
    })
    try {
      await pipeline(source, createWriteStream(archive, { flags: 'wx' }))
    } finally {
      clearTimeout(stall)
    }
    if (!matchesIntegrity(hash.digest('base64'), CLAUDE_RUNTIME_INTEGRITY)) {
      throw new Error('Claude-programmet klarade inte integritetskontrollen')
    }
    await extractZip(archive, staging)
    // npm tarballs hold the package under package/.
    const program = join(staging, 'package', 'claude.exe')
    if (!existsSync(program)) throw new Error('Claude-programmet saknas i paketet')
    await rm(runtimeDir(), { recursive: true, force: true })
    await mkdir(runtimeDir(), { recursive: true })
    await rename(program, claudeExecutablePath())
    await removeOtherVersions(root)
  } finally {
    await rm(archive, { force: true }).catch(() => undefined)
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}
