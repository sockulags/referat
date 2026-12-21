import { useState, type JSX } from 'react'
import type { MeetingInvitation } from '../../../shared/types'
import { strings } from '../strings'
import { ConfirmModal } from './ui/ConfirmModal'

export function Invitation({
  data,
  remove
}: {
  data: MeetingInvitation | null
  remove: () => Promise<void>
}): JSX.Element | null {
  const [confirm, setConfirm] = useState(false)
  const t = strings.calendar
  if (!data) return null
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
        onConfirm={() => {
          setConfirm(false)
          void remove()
        }}
      >
        {t.forgetBody}
      </ConfirmModal>
    </details>
  )
}
