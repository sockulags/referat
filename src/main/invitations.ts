// Keep the raw invitation separate from metadata, search and generated output.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import type { CalendarDefaults, CalendarEvent, MeetingInvitation } from '../shared/types'
import { agendaPreview } from './agenda'
import { invitationPath, readMeta } from './storage'
import { readOutlookInvitation } from './outlookCalendar'
import { writeJsonAtomic } from './jsonFile'

const pending = new Map<string, { task: Promise<void>; agendaRoute?: string }>()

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
  const agendaRoute = defaults.agenda ? defaults.agendaRoute : undefined
  const task = readOutlookInvitation(event, defaults)
    .then((data) => {
      if (pending.get(id)?.task === task && readMeta(id))
        writeJsonAtomic(path, { ...data, agendaRoute })
    })
    .catch(() => {
      console.error('Could not save local invitation')
    })
    .finally(() => {
      if (pending.get(id)?.task === task) pending.delete(id)
    })
  pending.set(id, { task, agendaRoute })
}

export async function getInvitation(id: string): Promise<MeetingInvitation | null> {
  await pending.get(id)?.task
  const data = readLocalInvitation(id)
  if (!data) return null
  delete data.agendaRoute
  return data
}

export async function getAgendaPreview(
  id: string,
  route: string
): Promise<ReturnType<typeof agendaPreview>> {
  const invitation = await getInvitation(id)
  return agendaPreview(invitation?.agenda ?? '', route)
}

/** A slow Outlook prompt for local-only fields must never hold up generation. */
export async function waitForAutomaticAgenda(id: string): Promise<void> {
  const entry = pending.get(id)
  if (entry?.agendaRoute) await entry.task
}

/** Read again at dispatch. A manual approval covers the exact preview and
 * recipient. The calendar rule only applies on the first automatic pass. */
export function summaryAgenda(id: string, route: string, approval?: string): string | undefined {
  const data = readLocalInvitation(id)
  if (!data?.agenda || (approval === undefined && data.agendaRoute !== route)) return
  const preview = agendaPreview(data.agenda, route)
  return approval === undefined || approval === preview?.approval ? preview?.text : undefined
}

function readLocalInvitation(id: string): (MeetingInvitation & { agendaRoute?: string }) | null {
  const path = invitationPath(id)
  if (!existsSync(path)) return null
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    const result: MeetingInvitation & { agendaRoute?: string } = {}
    if (typeof data.agendaRoute === 'string') result.agendaRoute = data.agendaRoute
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
