import { useEffect, useState, type JSX } from 'react'
import type { MeetingInvitation } from '../../../shared/types'
import { strings } from '../strings'
import { useApp } from '../store'
import { ConfirmModal } from './ui/ConfirmModal'

export function Invitation({ meetingId }: { meetingId: string }): JSX.Element | null {
  const [data, setData] = useState<MeetingInvitation | null>(null)
  const [confirm, setConfirm] = useState(false)
  const toast = useApp((s) => s.toast)
  const t = strings.calendar
  useEffect(() => {
    let current = true
    window.api
      .getInvitation(meetingId)
      .then((value) => {
        if (current) setData(value)
      })
      .catch(() => {
        if (current) toast(t.invitationError, 'error')
      })
    return () => {
      current = false
    }
  }, [meetingId, toast, t.invitationError])
  if (!data) return null
  const remove = async (): Promise<void> => {
    try {
      await window.api.removeInvitation(meetingId)
      setData(null)
    } catch {
      toast(t.invitationError, 'error')
    }
    setConfirm(false)
  }
  return (
    <details className="mt-3 text-sm text-fg-muted">
      <summary className="w-fit rounded cursor-pointer hover:text-fg focus-visible:outline-ring">
        {t.invitation}
      </summary>
      <div className="mt-2 rounded-xl border border-border bg-surface px-4 py-3 space-y-3">
        <p className="text-xs">{t.invitationNote}</p>
        {data.participants && (
          <div>
            <h3 className="font-medium text-fg">{t.participants}</h3>
            <p className="break-words">{data.participants.join(', ') || t.unavailableField}</p>
          </div>
        )}
        {data.agenda !== undefined && (
          <div>
            <h3 className="font-medium text-fg">{t.agenda}</h3>
            <p className="whitespace-pre-wrap break-words max-h-52 overflow-y-auto">
              {data.agenda || t.unavailableField}
            </p>
          </div>
        )}
        {data.truncated && <p className="text-xs">{t.truncated}</p>}
        <button
          type="button"
          className="text-xs rounded underline hover:text-fg focus-visible:outline-ring"
          onClick={() => setConfirm(true)}
        >
          {t.forget}
        </button>
      </div>
      <ConfirmModal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t.forgetTitle}
        confirmLabel={t.forget}
        onConfirm={() => void remove()}
      >
        {t.forgetBody}
      </ConfirmModal>
    </details>
  )
}
