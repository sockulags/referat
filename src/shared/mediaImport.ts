import { isLoopbackUrl } from './live'
import type { AppSettings } from './types'

export interface ImportOptions {
  title: string
  createdAt: string
  projectId: string
  templateId: string
  /** Compared in main before publishing the local copy. Never written to disk. */
  routes: string
}

type Providers = Pick<AppSettings, 'transcription' | 'summary'>

/** Omit inactive addresses (e.g. the HTTP endpoint saved before choosing Codex). */
export function importRoutes({ transcription: t, summary: s }: Providers): string {
  return JSON.stringify([
    t.preset === 'built-in' ? 'built-in' : ['server', t.baseUrl],
    s.backend === 'http' ? [s.apiFlavor, s.baseUrl] : s.backend
  ])
}

function address(url: string): string {
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol))
    return 'Kontrollera adressen i Inställningar'
  const host = new URL(url).host
  return isLoopbackUrl(url) ? 'På den här datorn · ' + host : host
}

/** The preview and a retry after a settings change show the same recipients.
 * Never display URL credentials, paths or query strings. */
export function importDestinations({
  transcription: t,
  summary: s
}: Providers): [string, string][] {
  const local = 'På den här datorn'
  const rows: [string, string][] = [
    ['Ljud för transkribering', t.preset === 'built-in' ? local : address(t.baseUrl)]
  ]
  rows.push(['Text för rättning och protokoll', summaryDestination(s)])
  return rows
}

export function summaryDestination(s: AppSettings['summary']): string {
  return s.backend === 'codex'
    ? 'Codex'
    : s.backend === 'claude'
      ? 'Claude'
      : address(s.baseUrl || (s.apiFlavor === 'anthropic' ? 'https://api.anthropic.com' : ''))
}
