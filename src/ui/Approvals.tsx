import { useCallback, useEffect, useState } from 'react'
import { decideCorrection, listPending, type Pending } from '../core/corrections'
import type { AppDb } from '../core/db'
import { dateWithDay, formatLocalTime } from '../core/time'
import { ReasonDialog } from './Dialogs'
import { SLOT_TEXT } from './types'
import { useAction } from './useAction'
import { ClipboardCheck } from './icons'

const time = (atUtc: string | null) => (atUtc ? formatLocalTime(new Date(atUtc)) : 'none')

/** Corrections waiting for the approver. */
export function Approvals({ db, onBusy }: { db: AppDb; onBusy: (busy: boolean) => void }) {
  const [rows, setRows] = useState<Pending[] | null>(null)
  const [rejecting, setRejecting] = useState<Pending | null>(null)
  const { run, busy, error } = useAction(onBusy)
  const load = useCallback(async () => setRows(await listPending(db)), [db])
  useEffect(() => void load(), [load])

  return (
    <section className="panel admin">
      <h1 tabIndex={-1} className="page-title"><ClipboardCheck size={30} />Approvals</h1>
      {rows?.length === 0 && <p className="empty">Nothing is waiting.</p>}
      <ul className="day-list">
        {rows?.map((r) => (
          <li key={r.correction.id}>
            <div className="who">
              <h3>{r.person.name}</h3>
              <p>{dateWithDay(r.correction.date)}</p>
            </div>
            <div className="day-notes">
              <p>
                {SLOT_TEXT[r.correction.slot]}: {time(r.oldAtUtc)} to {r.correction.kind === 'remove' ? 'removed' : time(r.newAtUtc)}
              </p>
              <p>Reason: {r.correction.reason}</p>
              <p>Asked by {r.correction.byName}</p>
            </div>
            <div className="actions">
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() => void run(async () => {
                  await decideCorrection(db, r.correction.id, true, '', new Date())
                  await load()
                })}
              >
                Approve
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => setRejecting(r)}>
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="field-error">{error}</p>}
      {rejecting && (
        <ReasonDialog
          title="Reject"
          person={rejecting.person}
          note="The time goes back to what it was before."
          perform={async (reason) => {
            await decideCorrection(db, rejecting.correction.id, false, reason, new Date())
            await load()
            setRejecting(null)
          }}
          onClose={() => setRejecting(null)}
          onBusy={onBusy}
        />
      )}
    </section>
  )
}
