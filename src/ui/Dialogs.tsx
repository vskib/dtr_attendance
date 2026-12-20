import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { verifyDbChain, type ChainResult } from '../core/chain'
import type { AppDb, Person } from '../core/db'
import { describeCheck } from './checkResult'
import { CircleCheck, TriangleAlert } from './icons'
import { useAction } from './useAction'

export function Modal(props: { titleId: string; busy: boolean; onClose: () => void; className?: string; children: ReactNode }) {
  const { titleId, busy, onClose, className, children } = props
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      // Chrome can still close the dialog on a second Esc. Keep it in step with React: reopen while saving, else cancel.
      onClose={() => {
        const d = ref.current
        if (busy) {
          if (d && !d.open) d.showModal()
        } else {
          onClose()
        }
      }}
    >
      {children}
    </dialog>
  )
}

export function ReasonDialog(props: {
  title: string
  person?: Person
  note?: string
  danger?: boolean
  children?: ReactNode // shown above the reason
  startAt?: RefObject<HTMLElement | null> // gets the focus first, instead of the reason
  check?: () => boolean // false stops the save: something in `children` is wrong, and it says what
  perform: (reason: string) => Promise<void>
  onClose: () => void
  onBusy: (busy: boolean) => void
}) {
  const { title, person, note, danger, children, startAt, check, perform, onClose, onBusy } = props
  const titleId = useId()
  const fieldId = useId()
  const [reason, setReason] = useState('')
  const [blank, setBlank] = useState(false)
  const { run, busy, error } = useAction(onBusy)
  // after the dialog opens, which focuses its first control: that can be the list in `children`
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => (startAt ?? field).current?.focus(), [])

  function submit(e: FormEvent) {
    e.preventDefault()
    const ok = check?.() ?? true
    const noReason = !reason.trim()
    setBlank(noReason)
    if (!ok || noReason) return
    void run(() => perform(reason))
  }

  return (
    <Modal titleId={titleId} busy={busy} onClose={onClose} className={danger ? 'danger-dialog' : undefined}>
      <form onSubmit={submit} noValidate>
        <h2 id={titleId}>{title}</h2>
        {person && <h3>{person.name}</h3>}
        {note && <p>{note}</p>}
        {children}
        <label htmlFor={fieldId}>Reason</label>
        <input
          id={fieldId}
          ref={field}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={blank}
          aria-describedby={blank ? `${fieldId}-error` : undefined}
        />
        {blank && (
          <p id={`${fieldId}-error`} role="alert" className="field-error">
            Enter a reason.
          </p>
        )}
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={danger ? 'btn danger' : 'btn primary'} disabled={busy}>
            {title}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function CheckDialog({ db, onClose }: { db: AppDb; onClose: () => void }) {
  const titleId = useId()
  const [result, setResult] = useState<ChainResult | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    verifyDbChain(db).then(
      (r) => current && setResult(r),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [db])

  let body: ReactNode = <p>Checking…</p>
  if (failed) {
    body = (
      <p role="alert" className="field-error">
        Something went wrong. Please try again.
      </p>
    )
  } else if (result) {
    body = (
      <p className={result.ok ? 'check-result' : 'check-result problem'} role={result.ok ? undefined : 'alert'}>
        {result.ok ? <CircleCheck /> : <TriangleAlert />}
        {describeCheck(result)}
      </p>
    )
  }
  return (
    <Modal titleId={titleId} busy={false} onClose={onClose}>
      <h2 id={titleId}>Check records</h2>
      <div aria-live="polite">{body}</div>
      <div className="actions">
        <button type="button" className="btn primary" autoFocus onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  )
}

