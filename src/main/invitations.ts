// Invitations stay separate from meta, exports, search and model inputs.
// Only the local meeting view can request these opt-in calendar fields.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import type { CalendarDefaults, CalendarEvent, MeetingInvitation } from '../shared/types'
import { invitationPath, readMeta } from './storage'
import { readOutlookInvitation } from './outlookCalendar'
import { writeJsonAtomic } from './jsonFile'

const pending = new Map<string, Promise<void>>()

/** Outlook may prompt, fail, or finish after cancellation. Never delay the
 * recording, recreate a deleted directory or overwrite a manual removal. */
export function captureInvitation(
  id: string,
  event: CalendarEvent,
  defaults: CalendarDefaults
): void {
  if (!defaults.participants && !defaults.agenda) return
  const path = invitationPath(id)
  if (pending.has(id) || existsSync(path)) return
  const task = readOutlookInvitation(event, defaults)
    .then((data) => {
      if (pending.get(id) === task && readMeta(id)) writeJsonAtomic(path, data)
    })
    .catch(() => {
      console.error('Could not save local invitation')
    })
    .finally(() => {
      if (pending.get(id) === task) pending.delete(id)
    })
  pending.set(id, task)
}

export async function getInvitation(id: string): Promise<MeetingInvitation | null> {
  const path = invitationPath(id)
  await pending.get(id)
  if (!existsSync(path)) return null
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    const result: MeetingInvitation = {}
    if (typeof data.agenda === 'string') result.agenda = data.agenda
    if (Array.isArray(data.participants))
      result.participants = data.participants.filter((n: unknown) => typeof n === 'string')
    if (!result.participants && result.agenda === undefined) return null
    if (data.truncated === true) result.truncated = true
    return result
  } catch {
    return null
  }
}

export function removeInvitation(id: string): void {
  pending.delete(id)
  rmSync(invitationPath(id), { force: true })
}
