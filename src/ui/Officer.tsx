import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { AppDb, Person } from '../core/db'
import { listPeople, reissueCard, reissueCards, resetPin, unlock } from '../core/people'
import { AddPerson } from './AddPerson'
import { BatchPeople, BatchPrint, batchNote, SelectionBar, type BatchPerson } from './BatchPrint'
import { CardPrint, TempPin } from './CardPrint'
import { CheckDialog, ReasonDialog } from './Dialogs'
import { LockKeyhole, Plus, TriangleAlert } from './icons'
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
type Dialog = { kind: 'newCard' | 'resetPin' | 'unlock'; person: Person } | { kind: 'batch'; people: BatchPerson[] } | { kind: 'check' } | null

function Done({ onDone }: { onDone: () => void }) {
  return (
    <button type="button" className="btn primary" onClick={onDone}>
      Done
    </button>
  )
}

export function Officer({ db, blockRef, refusals }: { db: AppDb; blockRef: MutableRefObject<Block>; refusals: number }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [screen, setScreen] = useState<Screen>({ kind: 'list' })
  const [dialog, setDialog] = useState<Dialog>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const restoreFocus = useRef(false)
  const seenRefusals = useRef(refusals)

  const block: Block = busy ? 'busy' : screen.kind === 'card' || screen.kind === 'batch' || screen.kind === 'pin' ? 'secret' : null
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

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
  }

  async function perform(d: Exclude<Dialog, null | { kind: 'check' }>, reason: string) {
    const now = new Date()
    if (d.kind === 'batch') {
      const cards = await reissueCards(db, d.people.map((p) => p.person.id), reason, now)
      setScreen({ kind: 'batch', cards })
    } else if (d.kind === 'newCard') {
      const { token } = await reissueCard(db, d.person.id, reason, now)
      if (selected.has(d.person.id)) toggle(d.person.id) // this card is already replaced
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
        <CardPrint person={screen.person} token={screen.token} tempPin={screen.tempPin}>
          <Done onDone={finish} />
        </CardPrint>
      </section>
    )
  } else if (screen.kind === 'batch') {
    content = (
      <BatchPrint
        cards={screen.cards}
        onDone={() => {
          setSelected(new Set())
          finish()
        }}
      />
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
        <div className="actions">
          <Done onDone={finish} />
        </div>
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
        {rows && (
          <SelectionBar
            shown={shown.map((r) => r.person)}
            selected={selected}
            onSelect={setSelected}
            onPrint={() => {
              const people = rows.filter((r) => selected.has(r.person.id)).map((r) => ({ person: r.person, hidden: !shown.includes(r) }))
              openDialog({ kind: 'batch', people })
            }}
          />
        )}
        <ul>
          {shown.map(({ person, locked }) => (
            <li key={person.id}>
              <label className="pick">
                <input type="checkbox" aria-label={`Select ${person.name}`} checked={selected.has(person.id)} onChange={() => toggle(person.id)} />
              </label>
              <div className="who">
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
      {dialog?.kind === 'batch' && (
        <ReasonDialog
          title="Print cards"
          note={batchNote(dialog.people.length)}
          perform={(reason) => perform(dialog, reason)}
          onBusy={onBusy}
          onClose={closeDialog}
        >
          <BatchPeople people={dialog.people} />
        </ReasonDialog>
      )}
      {dialog && dialog.kind !== 'check' && dialog.kind !== 'batch' && (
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
