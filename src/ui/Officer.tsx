import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { Actor } from '../core/actor'
import type { AppDb } from '../core/db'
import { hideTempPin, listPeople, removePerson, reissueCard, reissueCards, resetPin, unlock } from '../core/people'
import { AddPerson } from './AddPerson'
import { Approvals } from './Approvals'
import { Attendance } from './Attendance'
import { Backup } from './Backup'
import { Exceptions } from './Exceptions'
import { Reports } from './Reports'
import { BatchPeople, BatchPrint, batchNote } from './BatchPrint'
import { CardPrint, TempPin } from './CardPrint'
import { DtrScreen } from './DtrScreen'
import { Officers } from './Officers'
import { CheckDialog, ReasonDialog } from './Dialogs'
import { TriangleAlert, ArrowLeft, CalendarCheck, ClipboardCheck, DatabaseBackup, FileText, LogOut, UserCog, Users, Logo, Printer, Ellipsis } from './icons'
import { PeopleList, type Dialog, type Row } from './PeopleList'
import { ScheduleDialog } from './ScheduleDialog'
import type { Screen } from './types'
import { useDialog } from './useDialog'

/** Why leaving the officer page is refused: a one-time card or PIN is on screen, or a save is running. */
export type Block = 'secret' | 'busy' | null

const REASON_TEXT = {
  newCard: { title: 'New card', note: 'The old card will stop working.' },
  resetPin: { title: 'Reset PIN', note: 'The old PIN will stop working.' },
  unlock: { title: 'Unlock', note: undefined },
  remove: { title: 'Remove person', note: 'They leave the list and their card stops working. Past attendance is kept.' },
}
const REFUSAL_TEXT = { secret: 'Press Done first. This cannot be shown again.', busy: 'Please wait until this is saved.' }

// extra: behind "More" on a phone, where the bar has room for only a few
const TABS = [
  { kind: 'list', label: 'People', role: 'officer', Icon: Users, extra: false },
  { kind: 'attendance', label: 'Attendance', role: null, Icon: CalendarCheck, extra: false },
  { kind: 'exceptions', label: 'Exceptions', role: null, Icon: TriangleAlert, extra: true },
  { kind: 'dtr', label: 'DTR', role: null, Icon: FileText, extra: false },
  { kind: 'reports', label: 'Reports', role: null, Icon: Printer, extra: true },
  { kind: 'approvals', label: 'Approvals', role: 'approver', Icon: ClipboardCheck, extra: false },
  { kind: 'officers', label: 'Officers', role: 'approver', Icon: UserCog, extra: true },
  { kind: 'backup', label: 'Backup', role: 'officer', Icon: DatabaseBackup, extra: true },
] as const

function Done({ onDone }: { onDone: () => void }) {
  return (
    <button type="button" className="btn primary" onClick={onDone}>
      Done
    </button>
  )
}

export function Officer(props: {
  db: AppDb
  blockRef: MutableRefObject<Block>
  refusals: number
  actor: Actor | null // null = test mode, with no sign-in
  onSignOut: () => void
}) {
  const { db, blockRef, refusals, actor, onSignOut } = props
  const isOfficer = !actor || actor.roles.includes('officer')
  const tabs = TABS.filter((t) => (actor ? !t.role || actor.roles.includes(t.role) : t.kind !== 'officers'))
  const [more, setMore] = useState(false) // the phone menu's second row
  const [rows, setRows] = useState<Row[] | null>(null)
  const [showPins, setShowPins] = useState(true)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [screen, setScreen] = useState<Screen>(isOfficer ? { kind: 'list' } : { kind: 'attendance' })
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(false)
  const [secret, setSecret] = useState(false) // restored PINs are on screen
  const root = useRef<HTMLDivElement>(null)
  const seenRefusals = useRef(refusals)

  const block: Block = busy ? 'busy' : secret || screen.kind === 'card' || screen.kind === 'batch' || screen.kind === 'pin' ? 'secret' : null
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
    if (screen.kind !== 'add' && screen.kind !== 'edit') heading()?.focus() // the add form focuses its Name field instead
  }, [screen.kind])
  const { dialog, open: openDialog, close: closeDialog, leave: leaveDialog } = useDialog<Dialog>(heading)

  const refresh = useCallback(async () => {
    try {
      setRows(await listPeople(db))
      setShowPins((await db.meta.get('showTempPins'))?.value !== false)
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

  async function perform(d: Exclude<Dialog, { kind: 'check' | 'schedule' }>, reason: string) {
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
    } else if (d.kind === 'remove') {
      await removePerson(db, d.person.id, reason, now)
      if (selected.has(d.person.id)) toggle(d.person.id)
      await refresh()
      return closeDialog()
    } else {
      await unlock(db, d.person.id, reason, now)
      await refresh()
      return closeDialog()
    }
    leaveDialog()
  }

  const notice = !actor && (
    <div className="notice no-print">
      <TriangleAlert />
      Test mode: no Supabase project is set up, so this page has no login. Do not use it for real records.
    </div>
  )

  let content: ReactNode
  if (screen.kind === 'add' || screen.kind === 'edit') {
    content = (
      <AddPerson
        key={screen.kind}
        person={screen.kind === 'edit' ? screen.person : undefined}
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
  } else if (screen.kind === 'dtr') {
    content = <DtrScreen db={db} onBusy={onBusy} />
  } else if (screen.kind === 'officers') {
    content = <Officers />
  } else if (screen.kind === 'approvals') {
    content = <Approvals db={db} onBusy={onBusy} />
  } else if (screen.kind === 'backup') {
    content = <Backup db={db} onBusy={onBusy} onSecret={setSecret} />
  } else if (screen.kind === 'attendance') {
    content = <Attendance key={screen.date} db={db} onBusy={onBusy} canEdit={isOfficer} initialDate={screen.date} />
  } else if (screen.kind === 'reports') {
    content = <Reports db={db} />
  } else if (screen.kind === 'exceptions') {
    content = <Exceptions db={db} onOpen={(date) => setScreen({ kind: 'attendance', date })} />
  } else {
    content = (
      <PeopleList
        rows={rows}
        loadFailed={loadFailed}
        query={query}
        onQuery={setQuery}
        selected={selected}
        onSelect={setSelected}
        onToggle={toggle}
        onAdd={() => setScreen({ kind: 'add' })}
        onEdit={(person) => setScreen({ kind: 'edit', person })}
        showPins={showPins}
        onShowPins={(show) => void db.meta.put({ key: 'showTempPins', value: show }).then(refresh)}
        onHidePin={(id) => void hideTempPin(db, id).then(refresh)}
        onDialog={openDialog}
      />
    )
  }

  return (
    <div className="officer" ref={root}>
      <div className="side no-print">
      <div className="side-brand">
        <Logo size={40} />
        Tala Banga
      </div>
      <div className="subbar no-print">
        <strong>{actor ? actor.name : 'Officer'}</strong>
        <div className="actions">
          {actor && !block && (
            <button type="button" className="btn link" onClick={onSignOut}>
              <LogOut />
              Sign out
            </button>
          )}
          <a href="#/" className="btn link">
            <ArrowLeft />
            Back to station
          </a>
        </div>
      </div>
      {!secret && tabs.some((t) => t.kind === screen.kind) && (
        <nav className={more ? 'tabs open' : 'tabs'} aria-label="Officer screens">
          {tabs.map(({ kind, label, Icon, extra }) => (
            <button key={kind} type="button" className={extra ? 'btn extra' : 'btn'} aria-current={screen.kind === kind ? 'page' : undefined} onClick={() => { setMore(false); setScreen({ kind }); void refresh() }}>
              <Icon />
              {label}
            </button>
          ))}
          <button type="button" className={tabs.some((t) => t.extra && t.kind === screen.kind) ? 'btn more current' : 'btn more'} aria-expanded={more} onClick={() => setMore(!more)}>
            <Ellipsis />
            More
          </button>
        </nav>
      )}
      </div>
      <div className="content">
      {notice}
      {refused && block && (
        <p role="alert" className="notice">
          <TriangleAlert />
          {REFUSAL_TEXT[block]}
        </p>
      )}
      {content}
      </div>
      {dialog?.kind === 'batch' && (
        <ReasonDialog
          title="Print cards"
          note={batchNote(dialog.people.length)}
          perform={(reason) => perform(dialog, reason)}
          onBusy={onBusy}
          onClose={closeDialog}
        >
          <BatchPeople people={dialog.people} label="People who will get a new card" />
        </ReasonDialog>
      )}
      {dialog && dialog.kind !== 'check' && dialog.kind !== 'batch' && dialog.kind !== 'schedule' && (
        <ReasonDialog
          key={`${dialog.kind}-${dialog.person.id}`}
          title={REASON_TEXT[dialog.kind].title}
          person={dialog.person}
          note={REASON_TEXT[dialog.kind].note}
          danger={dialog.kind === 'remove'}
          perform={(reason) => perform(dialog, reason)}
          onBusy={onBusy}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'schedule' && (
        <ScheduleDialog
          db={db}
          people={dialog.people}
          onSaved={() => {
            if (dialog.fromSelection) setSelected(new Set())
            closeDialog()
          }}
          onClose={closeDialog}
          onBusy={onBusy}
        />
      )}
      {dialog?.kind === 'check' && <CheckDialog db={db} onClose={closeDialog} />}
    </div>
  )
}
