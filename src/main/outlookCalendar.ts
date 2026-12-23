// Reads the coming days' meetings from classic Outlook through its COM object
// model, the way Outlook add-ins do. Nothing to sign in to and nothing for IT
// to approve: Outlook is already signed in. Windows PowerShell does the COM
// part, so referat needs no native module. The new Outlook has no COM; there
// this reports 'unavailable'.

import { execFile } from 'child_process'
import { readFileSync } from 'fs'
import type {
  CalendarEvent,
  CalendarFetch,
  CalendarSelection,
  MeetingInvitation,
  CalendarDefaults
} from '../shared/types'
import { calendarDefaults, eventKey } from '../shared/calendar'

/** How many days ahead the calendar view and the scheduler look. */
export const CALENDAR_DAYS = 7

const TEAMS_URL_PROP =
  'http://schemas.microsoft.com/mapi/string/{00020329-0000-0000-C000-000000000046}/SkypeTeamsMeetingUrl'

const MAX_NAMES = 200
const MAX_AGENDA = 20000

// A schedule read must never touch protected invitation properties. Read
// just the selected fields for one exact occurrence in a separate process.
function script(launch: boolean, details: boolean): string {
  const operation = details
    ? `
  if (($id + '|' + $start) -cne $request.key) { continue }
  $result = @{}
  if ($request.participants) {
    $names = New-Object System.Collections.ArrayList
    try {
      foreach ($recipient in $a.Recipients) {
        if ($recipient.Type -eq 3) { continue }
        if ($names.Count -ge ${MAX_NAMES}) { $result.truncated = $true; break }
        $name = [string]$recipient.Name
        if ($name) { [void]$names.Add($name) }
      }
    } catch { $names.Clear() }
    $result.participants = @($names)
  }
  if ($request.agenda) {
    try {
      $body = [string]$a.Body
      if ($body.Length -gt ${MAX_AGENDA}) {
        $body = $body.Substring(0,${MAX_AGENDA})
        $result.truncated = $true
      }
      $result.agenda = $body
    } catch {}
  }
  [void]$out.Add($result)
  break
`
    : `
  $key = $id + '|' + $start
  $subject = ''
  if ($request.visible -ccontains $key -or
      ($request.hidden -cnotcontains $key -and
       (-not $a.IsRecurring -or $request.hiddenSeries -cnotcontains $id))) {
    try { $subject = [string]$a.Subject } catch {}
  }
  $location = ''
  try { $location = [string]$a.Location } catch {}
  $teams = ''
  try { $teams = [string]$a.PropertyAccessor.GetProperty('${TEAMS_URL_PROP}') } catch {}
  [void]$out.Add([ordered]@{
    id = $id
    subject = $subject
    start = $start
    end = $a.End.ToUniversalTime().ToString('o')
    recurring = [bool]$a.IsRecurring
    location = $location
    teamsUrl = $teams
  })
`
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$request = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine())) | ConvertFrom-Json
try {
  $ol = [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application')
} catch {
  if (-not $${launch}) { exit 3 }
  try { $ol = New-Object -ComObject Outlook.Application } catch { exit 3 }
}
$items = $ol.GetNamespace('MAPI').GetDefaultFolder(9).Items
$items.Sort('[Start]')
$items.IncludeRecurrences = $true
$from = ${details ? '[DateTimeOffset]::FromUnixTimeMilliseconds($request.startMs).LocalDateTime.Date' : '(Get-Date).Date'}
$to = $from.AddDays(${details ? 1 : CALENDAR_DAYS})
$filter = "[Start] < '" + $to.ToString('g') + "' AND [End] > '" + $from.ToString('g') + "'"
$out = New-Object System.Collections.ArrayList
foreach ($a in $items.Restrict($filter)) {
  if ($out.Count -ge 500) { break }
  if ($a.AllDayEvent -or $a.MeetingStatus -in @(5,7)) { continue }
  $id = [string]$a.GlobalAppointmentID
  if (-not $id) { $id = [string]$a.EntryID }
  $start = $a.Start.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'.000Z'", [Globalization.CultureInfo]::InvariantCulture)
  ${operation}
}
ConvertTo-Json -InputObject @($out) -Depth 3 -Compress
`
}

/** Outlook's OlMeetingStatus values for a meeting the organizer called off. */
const CANCELED = new Set([5, 7])

/** A COM date is to the second; trim .0000000 so keys stay the same across reads. */
function isoSeconds(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : new Date(Math.floor(ms / 1000) * 1000).toISOString()
}

/**
 * The script's JSON as calendar events, in start order. Leaves out all-day
 * events (no meeting to record) and canceled meetings. Rows with no usable
 * times are dropped; a missing GlobalAppointmentID falls back to the EntryID.
 */
export function eventsFromOutlookJson(json: string): CalendarEvent[] {
  const parsed = JSON.parse(json.trim() || '[]') as unknown
  const rows = (Array.isArray(parsed) ? parsed : [parsed]) as Record<string, unknown>[]
  const events: CalendarEvent[] = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    if (row.allDay === true || CANCELED.has(Number(row.meetingStatus))) continue
    const start = isoSeconds(row.start)
    const end = isoSeconds(row.end)
    const seriesId = String(row.id || row.entryId || '')
    if (!start || !end || !seriesId) continue
    events.push({
      key: eventKey(seriesId, start),
      seriesId,
      subject: String(row.subject ?? '').trim(),
      start,
      end,
      recurring: row.recurring === true,
      teamsUrl: /^https:\/\/teams\.microsoft\.com\//.test(String(row.teamsUrl ?? ''))
        ? String(row.teamsUrl)
        : '',
      location: String(row.location ?? '').trim()
    })
  }
  return events.sort((a, b) => a.start.localeCompare(b.start))
}

/** Data travels on stdin. Calendar ids and user text are never interpolated
 * into executable PowerShell or exposed as command line arguments. */
function query(launch: boolean, details: boolean, input: object): Promise<string | null> {
  const fixture = process.env.REFERAT_CALENDAR_FIXTURE?.trim()
  if (fixture) return Promise.resolve(readFileSync(fixture, 'utf-8'))
  if (process.platform !== 'win32') return Promise.resolve(null)
  const command = Buffer.from(script(launch, details), 'utf16le').toString('base64')
  return new Promise((resolve, reject) => {
    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', command],
      { windowsHide: true, timeout: 60_000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err?.code === 3) return resolve(null)
        if (err) return reject(new Error(details ? 'Outlook' : (stderr || err.message).trim()))
        resolve(stdout)
      }
    )
    child.stdin?.on('error', reject)
    child.stdin?.end(Buffer.from(JSON.stringify(input)).toString('base64') + '\n')
  })
}

export function titlePolicy(selection: CalendarSelection): {
  hidden: string[]
  visible: string[]
  hiddenSeries: string[]
} {
  const keys = (rules: Record<string, CalendarDefaults> = {}, show = false): string[] =>
    Object.keys(rules).filter((key) => rules[key].title === show)
  return {
    hidden: keys(selection.occurrenceDefaults),
    visible: keys(selection.occurrenceDefaults, true),
    hiddenSeries: keys(selection.seriesDefaults)
  }
}

export async function readOutlookCalendar(
  launch: boolean,
  selection: CalendarSelection
): Promise<CalendarFetch> {
  try {
    const json = await query(launch, false, titlePolicy(selection))
    if (json === null) return { status: 'unavailable' }
    const events = eventsFromOutlookJson(json).map((e) =>
      calendarDefaults(e, selection).title ? e : { ...e, subject: '' }
    )
    return { status: 'ok', events }
  } catch (error) {
    return { status: 'error', message: String(error) }
  }
}

export function invitationFields(
  row: Partial<MeetingInvitation>,
  fields: CalendarDefaults
): MeetingInvitation {
  const result: MeetingInvitation = {}
  if (fields.participants) {
    const names = Array.isArray(row.participants) ? row.participants : []
    result.participants = names
      .slice(0, MAX_NAMES)
      .filter((name): name is string => typeof name === 'string')
      .map((name) => name.trim())
      .filter(Boolean)
    if (names.length > MAX_NAMES) result.truncated = true
  }
  if (fields.agenda) {
    const text = typeof row.agenda === 'string' ? row.agenda : ''
    result.agenda = text.slice(0, MAX_AGENDA).trim()
    if (text.length > MAX_AGENDA) result.truncated = true
  }
  if (row.truncated === true) result.truncated = true
  return result
}

/** Never launch Outlook to retrieve protected fields. Failure leaves just
 * the requested empty fields, so the meeting view can explain missing data. */
export async function readOutlookInvitation(
  event: CalendarEvent,
  fields: CalendarDefaults
): Promise<MeetingInvitation> {
  if (!fields.participants && !fields.agenda) return {}
  try {
    const json = await query(false, true, {
      key: event.key,
      startMs: Date.parse(event.start),
      participants: fields.participants,
      agenda: fields.agenda
    })
    const parsed = JSON.parse(json || '[]')
    const rows = Array.isArray(parsed) ? parsed : [parsed]
    const row = process.env.REFERAT_CALENDAR_FIXTURE?.trim()
      ? rows.find((item) => eventsFromOutlookJson(JSON.stringify(item))[0]?.key === event.key)
      : rows[0]
    return invitationFields(row ?? {}, fields)
  } catch {
    return invitationFields({}, fields)
  }
}
