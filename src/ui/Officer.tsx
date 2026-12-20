import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { verifyDbChain, type ChainResult } from '../core/chain'
import type { AppDb, Person, PersonType } from '../core/db'
import { listPeople, registerPerson, reissueCard, resetPin, unlock } from '../core/people'
import { CardPrint, TempPin } from './CardPrint'
import { CircleCheck, LockKeyhole, Plus, Printer, TriangleAlert } from './icons'

const GENERIC_ERROR = 'Something went wrong. Nothing was saved. Please try again.'

const TYPES: { value: PersonType; label: string }[] = [
  { value: 'official', label: 'Official' },
  { value: 'staff', label: 'Staff' },
  { value: 'tanod', label: 'Tanod' },
  { value: 'bhw', label: 'BHW' },
  { value: 'other', label: 'Other' },
]
const typeLabel = (t: PersonType) => TYPES.find((x) => x.value === t)?.label ?? t

const REASON_TEXT = {
  newCard: { title: 'New card', note: 'The old card will stop working.' },
  resetPin: { title: 'Reset PIN', note: 'The old PIN will stop working.' },
  unlock: { title: 'Unlock', note: undefined },
}

type Row = { person: Person; locked: boolean }
type Screen =
  | { kind: 'list' }
  | { kind: 'add' }
  | { kind: 'card'; person: Person; token: string; tempPin?: string }
  | { kind: 'pin'; person: Person; tempPin: string }
type Dialog = { kind: 'newCard' | 'resetPin' | 'unlock'; person: Person } | { kind: 'check' } | null

/** Runs one action at a time. A second call while one is running is ignored. */
function useAction() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch {
      setError(GENERIC_ERROR)
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [])
  return { run, busy, error }
}

function Modal({ titleId, busy, onClose, children }: { titleId: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
    >
      {children}
    </dialog>
  )
}

function ReasonDialog(props: {
  title: string
  person: Person
  note?: string
  perform: (reason: string) => Promise<void>
  onClose: () => void
}) {
  const { title, person, note, perform, onClose } = props
  const titleId = useId()
  const fieldId = useId()
  const [reason, setReason] = useState('')
  const [blank, setBlank] = useState(false)
  const { run, busy, error } = useAction()

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setBlank(true)
    setBlank(false)
    void run(() => perform(reason))
  }

  return (
    <Modal titleId={titleId} busy={busy} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <h2 id={titleId}>{title}</h2>
        <h3>{person.name}</h3>
        {note && <p>{note}</p>}
        <label htmlFor={fieldId}>Reason</label>
        <input
          id={fieldId}
          autoFocus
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
          <button type="submit" className="btn primary" disabled={busy}>
            {title}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function CheckDialog({ db, onClose }: { db: AppDb; onClose: () => void }) {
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
  } else if (result?.ok) {
    body = (
      <p className="check-result">
        <CircleCheck />
        {result.count === 1 ? '1 record is intact' : `All ${result.count} records are intact`}
      </p>
    )
  } else if (result) {
    body = (
      <p className="check-result problem" role="alert">
        <TriangleAlert />
        Problem found at record {result.seq}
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

function AddPerson({ db, onCancel, onRegistered }: { db: AppDb; onCancel: () => void; onRegistered: (s: Screen) => void }) {
  const [name, setName] = useState('')
  const [position, setPosition] = useState('')
  const [personType, setPersonType] = useState<PersonType>('official')
  const [errors, setErrors] = useState({ name: false, position: false })
  const nameRef = useRef<HTMLInputElement>(null)
  const positionRef = useRef<HTMLInputElement>(null)
  const { run, busy, error } = useAction()

  function submit(e: FormEvent) {
    e.preventDefault()
    const next = { name: !name.trim(), position: !position.trim() }
    setErrors(next)
    if (next.name) return nameRef.current?.focus()
    if (next.position) return positionRef.current?.focus()
    void run(async () => {
      const r = await registerPerson(db, { name, position, personType }, new Date())
      onRegistered({ kind: 'card', person: r.person, token: r.token, tempPin: r.tempPin })
    })
  }

  return (
    <section className="panel admin">
      <form onSubmit={submit} noValidate>
        <h1 className="page-title">Add person</h1>
        <label>
          Name
          <input
            ref={nameRef}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={errors.name}
            aria-describedby={errors.name ? 'name-error' : undefined}
          />
        </label>
        {errors.name && (
          <p id="name-error" role="alert" className="field-error">
            Enter a name.
          </p>
        )}
        <label>
          Position
          <input
            ref={positionRef}
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            aria-invalid={errors.position}
            aria-describedby={errors.position ? 'position-error' : undefined}
          />
        </label>
        {errors.position && (
          <p id="position-error" role="alert" className="field-error">
            Enter a position.
          </p>
        )}
        <label>
          Type
          <select value={personType} onChange={(e) => setPersonType(e.target.value as PersonType)}>
            {TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            Register
          </button>
        </div>
      </form>
    </section>
  )
}

function Done({ onDone, children }: { onDone: () => void; children?: ReactNode }) {
  return (
    <div className="actions no-print">
      {children}
      <button type="button" className="btn primary" onClick={onDone}>
        Done
      </button>
    </div>
  )
}

export function Officer({ db }: { db: AppDb }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [query, setQuery] = useState('')
  const [screen, setScreen] = useState<Screen>({ kind: 'list' })
  const [dialog, setDialog] = useState<Dialog>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  const refresh = useCallback(async () => {
    try {
      setRows(await listPeople(db))
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }, [db])
  useEffect(() => {
    void refresh()
  }, [refresh])

  const finish = () => {
    setScreen({ kind: 'list' })
    void refresh()
  }

  async function perform(d: NonNullable<Dialog> & { person: Person }, reason: string) {
    const now = new Date()
    if (d.kind === 'newCard') {
      const { token } = await reissueCard(db, d.person.id, reason, now)
      setScreen({ kind: 'card', person: d.person, token })
    } else if (d.kind === 'resetPin') {
      const { tempPin } = await resetPin(db, d.person.id, reason, now)
      setScreen({ kind: 'pin', person: d.person, tempPin })
    } else {
      await unlock(db, d.person.id, reason, now)
      await refresh()
    }
    setDialog(null)
  }

  const notice = (
    <div className="notice no-print">
      <TriangleAlert />
      Test version: this page has no login yet. Do not use it for real records.
    </div>
  )

  let content: ReactNode
  if (screen.kind === 'add') {
    content = (
      <AddPerson
        db={db}
        onCancel={() => setScreen({ kind: 'list' })}
        onRegistered={(s) => {
          setScreen(s)
          void refresh()
        }}
      />
    )
  } else if (screen.kind === 'card') {
    content = (
      <section className="panel admin">
        <h1 className="page-title no-print">Card ready</h1>
        <CardPrint person={screen.person} token={screen.token} tempPin={screen.tempPin} />
        <Done onDone={finish}>
          <button type="button" className="btn" onClick={() => window.print()}>
            <Printer />
            Print
          </button>
        </Done>
      </section>
    )
  } else if (screen.kind === 'pin') {
    content = (
      <section className="panel admin">
        <h1 className="page-title">New temporary PIN</h1>
        <div className="ready">
          <div>
            <h3>{screen.person.name}</h3>
            <p className="hint">{screen.person.position}</p>
          </div>
          <TempPin pin={screen.tempPin} />
        </div>
        <Done onDone={finish} />
      </section>
    )
  } else {
    const q = query.trim().toLowerCase()
    const shown = rows?.filter((r) => r.person.name.toLowerCase().includes(q)) ?? []
    content = (
      <section className="panel admin">
        <div className="toolbar">
          <h1 className="page-title">People</h1>
          <div className="actions">
            <button type="button" className="btn" onClick={() => setDialog({ kind: 'check' })}>
              Check records
            </button>
            <button type="button" className="btn primary" onClick={() => setScreen({ kind: 'add' })}>
              <Plus />
              Add person
            </button>
          </div>
        </div>
        <label>
          Search by name
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {loadFailed && (
          <p role="alert" className="field-error">
            Something went wrong. Please reload the page.
          </p>
        )}
        {rows && rows.length === 0 && <p className="empty">No people yet. Add the first person.</p>}
        {rows && rows.length > 0 && shown.length === 0 && <p className="empty">No one matches that name.</p>}
        <ul>
          {shown.map(({ person, locked }) => (
            <li key={person.id}>
              <div>
                <h3>
                  {person.name}
                  {locked && (
                    <span className="locked">
                      <LockKeyhole />
                      Locked
                    </span>
                  )}
                </h3>
                <p>
                  {person.position} · {typeLabel(person.personType)}
                </p>
              </div>
              <div className="actions">
                <button type="button" className="btn" onClick={() => setDialog({ kind: 'newCard', person })}>
                  New card
                </button>
                <button type="button" className="btn" onClick={() => setDialog({ kind: 'resetPin', person })}>
                  Reset PIN
                </button>
                {locked && (
                  <button type="button" className="btn" onClick={() => setDialog({ kind: 'unlock', person })}>
                    Unlock
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  return (
    <div className="officer">
      <div className="subbar no-print">
        <strong>Officer</strong>
        <a href="#/" className="btn link">
          Back to station
        </a>
      </div>
      {notice}
      {content}
      {dialog && dialog.kind !== 'check' && (
        <ReasonDialog
          key={`${dialog.kind}-${dialog.person.id}`}
          title={REASON_TEXT[dialog.kind].title}
          person={dialog.person}
          note={REASON_TEXT[dialog.kind].note}
          perform={(reason) => perform(dialog, reason)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'check' && <CheckDialog db={db} onClose={() => setDialog(null)} />}
    </div>
  )
}
