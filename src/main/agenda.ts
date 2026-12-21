import { createHash } from 'node:crypto'
import type { SummarySettings } from '../shared/types'

function fingerprint(parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

/** Bind a calendar choice to the active destination, without saving URLs or credentials. */
export function summaryRoute(
  s: Pick<SummarySettings, 'backend' | 'model' | 'baseUrl' | 'apiFlavor'>
): string {
  return fingerprint([
    s.backend,
    s.model,
    ...(s.backend === 'http' ? [s.apiFlavor, s.baseUrl] : [])
  ])
}

export function agendaPreview(
  body: string,
  route: string
): { text: string; approval: string } | null {
  // Remove common join details. Invitation prose can still be sensitive.
  const text = body
    .split(/\r?\n/)
    .filter(
      (line) =>
        !/^\s*(?:(?:mötes|meeting)[ -]?id|lösenord|passcode|password|pinkod)\s*:/i.test(line)
    )
    .join('\n')
    .replace(/\b(?:https?:\/\/|www\.|mailto:|tel:)\S+|(?<!\S)\S+@\S+\.\S+/gi, '')
    .replace(/^[ \t_=-]{5,}$/gm, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4000)
    .trimEnd()
  return text ? { text, approval: fingerprint([route, text]) } : null
}
