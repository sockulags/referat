import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { speakerChoices } from '../shared/speakerNames'
import { numberedTranscript } from './evidence'
import type { CalendarEvent, MeetingInvitation } from '../shared/types'
import {
  captureInvitation,
  getInvitation,
  removeInvitation,
  summaryAgenda,
  getAgendaPreview,
  waitForAutomaticAgenda
} from './invitations'
import {
  createMeeting,
  deleteMeeting,
  renameMeeting,
  renameSpeaker,
  writeTranscript,
  getMeeting,
  listMeetings,
  invitationPath,
  setMeetingProject
} from './storage'

const root = mkdtempSync(join(tmpdir(), 'referat-invitations-'))
const read = vi.hoisted(() => vi.fn<() => Promise<MeetingInvitation>>())
vi.mock('electron', () => ({ app: { getPath: () => root }, safeStorage: {} }))
vi.mock('./outlookCalendar', () => ({ readOutlookInvitation: read }))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const event: CalendarEvent = {
  key: 'x',
  subject: 'Budget',
  seriesId: 's',
  start: '',
  end: '',
  recurring: true,
  teamsUrl: '',
  location: ''
}
const fields = { title: true, participants: true, agenda: true }
const invitation = { participants: ['Åsa', 'Åse'], agenda: 'Privat dagordning' }

describe('local invitation storage', () => {
  it('keeps opt-in text out of lists and meeting detail and preserves later edits', async () => {
    const { id } = createMeeting(event.subject, 'protokoll')
    const response = Promise.withResolvers<MeetingInvitation>()
    read.mockReturnValueOnce(response.promise)
    captureInvitation(id, event, fields)
    captureInvitation(id, event, fields)
    renameMeeting(id, 'Mitt namn')
    setMeetingProject(id, 'changed')
    response.resolve(invitation)
    expect(await getInvitation(id)).toEqual(invitation)
    expect(JSON.stringify([listMeetings(), getMeeting(id)])).not.toMatch(/Åsa|Privat dagordning/)
    expect(getMeeting(id)).toMatchObject({
      title: 'Mitt namn',
      projectId: 'changed',
      templateId: 'protokoll'
    })
    removeInvitation(id)
    expect(await getInvitation(id)).toBeNull()
    expect(getMeeting(id)?.title).toBe('Mitt namn')
  })
  it('uses only a confirmed participant in numbered transcript input and keeps the original segment ids', async () => {
    const { id } = createMeeting(event.subject)
    read.mockResolvedValueOnce(invitation)
    captureInvitation(id, event, fields)
    writeTranscript(id, {
      language: 'sv',
      text: 'Vi beslutar att vänta.',
      segments: [
        { id: 'one', speaker: 'S1', startSec: 0, endSec: 2, text: 'Vi beslutar att vänta.' }
      ],
      speakers: { S1: 'Talare 1' }
    })
    const local = await getInvitation(id)
    const detail = getMeeting(id)!
    const names = speakerChoices(detail.transcript, local?.participants).get('S1')!.names
    expect(names).toEqual(['Åsa', 'Åse'])
    expect(numberedTranscript(detail.transcript!)).toBe('[1] Talare 1: Vi beslutar att vänta.')
    expect(JSON.stringify(getMeeting(id))).not.toMatch(/Åsa|Åse|Privat dagordning/)
    renameSpeaker(id, 'S1', names[1], detail.transcriptRevision)
    removeInvitation(id)
    const changed = getMeeting(id)!
    expect(changed.transcriptRevision).not.toBe(detail.transcriptRevision)
    expect(changed.transcript!.segments).toEqual(detail.transcript!.segments)
    expect(numberedTranscript(changed.transcript!)).toBe('[1] Åse: Vi beslutar att vänta.')
    expect(JSON.stringify(changed)).not.toMatch(/Åsa|Privat dagordning/)
  })
  it('binds a calendar approval to the destination while reading only the stored body', async () => {
    const { id } = createMeeting(event.subject)
    const response = Promise.withResolvers<MeetingInvitation>()
    read.mockReturnValueOnce(response.promise)
    captureInvitation(id, event, { ...fields, agendaRoute: 'local' })
    const ready = waitForAutomaticAgenda(id)
    response.resolve(invitation)
    await ready
    expect(summaryAgenda(id, 'local')).toBe(invitation.agenda)
    expect(summaryAgenda(id, 'different')).toBeUndefined()
    expect(await getInvitation(id)).toEqual(invitation)
    removeInvitation(id)
    expect(summaryAgenda(id, 'local')).toBeUndefined()
  })
  it('needs a matching one-time preview for old local data and fails closed on changes or removal', async () => {
    const { id } = createMeeting(event.subject)
    const response = Promise.withResolvers<MeetingInvitation>()
    read.mockReturnValueOnce(response.promise)
    captureInvitation(id, event, fields)
    await waitForAutomaticAgenda(id) // no waiting for a local-only Outlook prompt
    response.resolve(invitation)
    const preview = (await getAgendaPreview(id, 'local'))!
    expect(summaryAgenda(id, 'local')).toBeUndefined()
    expect(summaryAgenda(id, 'local', preview.approval)).toBe(invitation.agenda)
    expect(summaryAgenda(id, 'elsewhere', preview.approval)).toBeUndefined()
    writeFileSync(invitationPath(id), JSON.stringify({ agenda: 'Ny text' }))
    expect(summaryAgenda(id, 'local', preview.approval)).toBeUndefined()
    removeInvitation(id)
    expect(await getAgendaPreview(id, 'local')).toBeNull()
    expect(summaryAgenda(id, 'local', preview.approval)).toBeUndefined()
  })
  it('does not resurrect a recording or its data after removal', async () => {
    for (const remove of [removeInvitation, deleteMeeting]) {
      const { id } = createMeeting(event.subject)
      const response = Promise.withResolvers<MeetingInvitation>()
      read.mockReturnValueOnce(response.promise)
      captureInvitation(id, event, fields)
      const load = getInvitation(id)
      remove(id)
      response.resolve(invitation)
      expect(await load).toBeNull()
      expect(existsSync(invitationPath(id))).toBe(false)
    }
  })
  it('tolerates old meetings and broken data and validates meeting ids', async () => {
    const { id } = createMeeting(event.subject)
    expect(await getInvitation(id)).toBeNull()
    writeFileSync(invitationPath(id), '{')
    expect(await getInvitation(id)).toBeNull()
    expect(() => removeInvitation('../outside')).toThrow()
    await expect(getInvitation('../outside')).rejects.toThrow()
    deleteMeeting(id)
    expect(existsSync(invitationPath(id))).toBe(false)
  })
})
