import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { AppDb, Person } from '../core/db'
import { listPeople, reissueCard, resetPin, unlock } from '../core/people'
import { AddPerson } from './AddPerson'
import { CardPrint, TempPin } from './CardPrint'
import { CheckDialog, ReasonDialog } from './Dialogs'
import { LockKeyhole, Plus, Printer, TriangleAlert } from './icons'
import { typeLabel, type Screen } from './types'

/** Why leaving the officer page is refused: a one-time card or PIN is on screen, or a save is running. */
export type Block = 'secret' | 'busy' | null

const REASON_TEXT = {
  newCard: { title: 'New card', note: 'The old card will stop working.' },
  resetPin: { title: 'Reset PIN', note: 'The old PIN will stop working.' },
  unlock: { title: 'Unlock', note: undefined },
}
const REFUSAL_TEXT = { secret: 'Press Done first. This cannot be shown again.', busy: 'Please wait until this is saved.' }

type Row = { person: Person; locked: boolean }
type Dialog = { kind: 'newCard' | 'resetPin' | 'unlock'; person: Person } | { kind: 'check' } | null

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

export function Officer({ db, blockRef, refusals }: { db: AppDb; blockRef: MutableRefObject<Block>; refusals: number }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [query, setQuery] = useState('')
  const [screen, setScreen] = useState<Screen>({ kind: 'list' })
  const [dialog, setDialog] = useState<Dialog>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const restoreFocus = useRef(false)
  const seenRefusals = useRef(refusals)

  const block: Block = busy ? 'busy' : screen.kind === 'card' || screen.kind === 'pin' ? 'secret' : null
  const onBusy = useCallback(
    (b: boolean) => {
      if (b) blockRef.current = 'busy' // set at once, before the next render
      setBusy(b)
    },
    [blockRef],
  )
  useLayoutEffect(() => {
    blockRef.current = block
  }, [block, blockRef])
  useEffect(() => () => void (blockRef.current = null), [blockRef])

  useEffect(() => {
    if (refusals !== seenRefusals.current) {
      seenRefusals.current = refusals
      setRefused(true)
    }
  }, [refusals])
  useEffect(() => {
    if (!block) setRefused(false)
  }, [block])

  // A reload or closing the tab would lose a one-time card or PIN, so the browser asks first.
  useEffect(() => {
    if (!block) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [block])

  const heading = () => root.current?.querySelector<HTMLElement>('h1')
  const firstScreen = useRef(true)
  useEffect(() => {
    if (firstScreen.current) {
      firstScreen.current = false
      return
    }
    if (screen.kind !== 'add') heading()?.focus() // the add form focuses its Name field instead
  }, [screen.kind])
  useEffect(() => {
    if (dialog || !restoreFocus.current) return
    restoreFocus.current = false
    const o = opener.current
    ;(o?.isConnected ? o : heading())?.focus()
  }, [dialog])

  const openDialog = (d: NonNullable<Dialog>) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDialog(d)
  }
  const closeDialog = () => {
    restoreFocus.current = true
    setDialog(null)
  }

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
      return closeDialog()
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
        onBusy={onBusy}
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
        <h1 tabIndex={-1} className="page-title no-print">Card ready</h1>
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
        <h1 tabIndex={-1} className="page-title">New temporary PIN</h1>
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
          <h1 tabIndex={-1} className="page-title">People</h1>
          <div className="actions">
            <button type="button" className="btn" onClick={() => openDialog({ kind: 'check' })}>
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
                <button type="button" className="btn" onClick={() => openDialog({ kind: 'newCard', person })}>
                  New card
                </button>
                <button type="button" className="btn" onClick={() => openDialog({ kind: 'resetPin', person })}>
                  Reset PIN
                </button>
                {locked && (
                  <button type="button" className="btn" onClick={() => openDialog({ kind: 'unlock', person })}>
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
    <div className="officer" ref={root}>
      <div className="subbar no-print">
        <strong>Officer</strong>
        <a href="#/" className="btn link">
          Back to station
        </a>
      </div>
      {notice}
      {refused && block && (
        <p role="alert" className="notice">
          <TriangleAlert />
          {REFUSAL_TEXT[block]}
        </p>
      )}
      {content}
      {dialog && dialog.kind !== 'check' && (
        <ReasonDialog
          key={`${dialog.kind}-${dialog.person.id}`}
          title={REASON_TEXT[dialog.kind].title}
          person={dialog.person}
          note={REASON_TEXT[dialog.kind].note}
          perform={(reason) => perform(dialog, reason)}
          onBusy={onBusy}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'check' && <CheckDialog db={db} onClose={closeDialog} />}
    </div>
  )
}
