import type { Transcript } from './types'

// Source attribution separates two audio channels, not individual voices.
export const MIC_SPEAKER = 'MIC'
export const SYSTEM_SPEAKER = 'SYS'

export function isDefaultSpeakerName(name: string): boolean {
  return /^Talare \d+$/.test(name)
}

export interface SpeakerChoices {
  voice?: string
  invitedVoice: boolean
  names: string[]
  ambiguous: boolean
}

function key(name: string): string {
  return name.trim().replace(/\s+/gu, ' ').normalize('NFC').toLocaleLowerCase('sv')
}

/** The roster is a pool of choices, never an assignment by speaking order,
 * attendance, first name, or elimination. Only recognition can rank a name. */
export function speakerChoices(
  transcript: Pick<Transcript, 'speakers' | 'speakerSuggestions'> | undefined,
  participants: readonly string[] = []
): Map<string, SpeakerChoices> {
  const result = new Map<string, SpeakerChoices>()
  const speakers = Object.entries(transcript?.speakers ?? {}).filter(
    ([, name]) => typeof name === 'string'
  )
  const assigned = new Set(speakers.map(([, name]) => key(name)))
  const unique = new Map<string, string>()
  const duplicates = new Set<string>()
  for (const raw of participants) {
    const name = raw.trim().replace(/\s+/gu, ' ').normalize('NFC')
    const id = key(name)
    if (
      !name ||
      assigned.has(id) ||
      isDefaultSpeakerName(name) ||
      /@|:\/\/|\p{Cc}|\p{Cf}/u.test(name)
    )
      continue
    if (unique.has(id)) duplicates.add(id)
    unique.set(id, name)
  }
  for (const id of duplicates) unique.delete(id)
  const names = [...unique.values()].sort((a, b) => a.localeCompare(b, 'sv'))
  for (const [id, label] of speakers) {
    if (id === MIC_SPEAKER || id === SYSTEM_SPEAKER || !isDefaultSpeakerName(label)) continue
    const suggested = transcript?.speakerSuggestions?.[id]
    const voice =
      typeof suggested === 'string' &&
      suggested &&
      !assigned.has(key(suggested)) &&
      !duplicates.has(key(suggested))
        ? suggested
        : undefined
    const match = voice && unique.get(key(voice))
    result.set(id, {
      voice,
      invitedVoice: !!match,
      // Keep profile spelling on confirmation to avoid a second voice profile.
      names: match && voice ? [voice, ...names.filter((n) => n !== match)] : names,
      ambiguous: duplicates.size > 0
    })
  }
  return result
}
