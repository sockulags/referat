import { useEffect, useState } from 'react'
import type { MeetingInvitation } from '../../../shared/types'
import { strings } from '../strings'
import { useApp } from '../store'

export function useInvitation(meetingId?: string): {
  data: MeetingInvitation | null
  remove: () => Promise<void>
} {
  const [saved, setSaved] = useState<{ id: string; data: MeetingInvitation | null }>()
  const toast = useApp((s) => s.toast)
  const t = strings.calendar
  useEffect(() => {
    if (!meetingId) return
    let current = true
    window.api
      .getInvitation(meetingId)
      .then((value) => {
        if (current) setSaved({ id: meetingId, data: value })
      })
      .catch(() => {
        if (current) toast(t.invitationError, 'error')
      })
    return () => {
      current = false
    }
  }, [meetingId, toast, t.invitationError])
  const remove = async (): Promise<void> => {
    if (!meetingId) return
    try {
      await window.api.removeInvitation(meetingId)
      setSaved(undefined)
    } catch {
      toast(t.invitationError, 'error')
    }
  }
  return { data: saved && saved.id === meetingId ? saved.data : null, remove }
}
