import { useState } from 'react'
import type { Person, PersonType } from '../core/db'
import { SelectionBar, type BatchPerson } from './BatchPrint'
import { LockKeyhole, Plus, CalendarDays, IdCard, KeyRound, LockOpen, ShieldCheck, Users, ChevronDown, Pencil, Trash, EyeOff } from './icons'
import { TYPES, typeColor, typeLabel } from './types'

export type Row = { person: Person; locked: boolean; tempPin?: string }
export type Dialog =
  | { kind: 'newCard' | 'resetPin' | 'unlock' | 'remove'; person: Person }
  | { kind: 'batch'; people: BatchPerson[] }
  | { kind: 'schedule'; people: BatchPerson[]; fromSelection: boolean }
  | { kind: 'check' }

/** First letters of the first and last name. */
const initials = (name: string) => {
  const words = name.trim().split(/\s+/)
  return `${words[0]?.[0] ?? ''}${words.length > 1 ? words[words.length - 1][0] : ''}`.toUpperCase()
}

/** The officer's list of people, with its search, selection and row buttons. */
export function PeopleList(props: {
  rows: Row[] | null
  loadFailed: boolean
  query: string
  onQuery: (query: string) => void
  selected: ReadonlySet<string>
  onSelect: (selected: ReadonlySet<string>) => void
  onToggle: (personId: string) => void
  onAdd: () => void
  onEdit: (person: Person) => void
  showPins: boolean
  onShowPins: (show: boolean) => void
  onHidePin: (personId: string) => void
  onDialog: (dialog: Dialog) => void
}) {
  const { rows, loadFailed, query, onQuery, selected, onSelect, onToggle, onAdd, onEdit, onDialog, showPins, onShowPins, onHidePin } = props
  const [open, setOpen] = useState<string | null>(null) // whose actions are showing
  const q = query.trim().toLowerCase()
  const [category, setCategory] = useState<PersonType | 'all'>('all')
  const shown = rows?.filter((r) => (category === 'all' || r.person.personType === category) && r.person.name.toLowerCase().includes(q)) ?? []
  const count = (type: PersonType) => rows?.filter((r) => r.person.personType === type).length ?? 0
  const groups = TYPES.map((t) => ({ ...t, members: shown.filter((r) => r.person.personType === t.value) })).filter((g) => g.members.length > 0)
  const selectedPeople = () =>
    (rows ?? []).filter((r) => selected.has(r.person.id)).map((r) => ({ person: r.person, hidden: !shown.includes(r) }))
  return (
    <section className="panel admin">
      <div className="toolbar">
        <h1 tabIndex={-1} className="page-title"><Users size={30} />People</h1>
        <div className="actions">
          <button type="button" className="btn" onClick={() => onDialog({ kind: 'check' })}>
            <ShieldCheck />
            Check records
          </button>
          <button type="button" className="btn primary" onClick={onAdd}>
            <Plus />
            Add person
          </button>
        </div>
      </div>
      <label>
        Search by name
        <input type="search" value={query} onChange={(e) => onQuery(e.target.value)} />
      </label>
      <div className="categories" role="group" aria-label="Category">
        {[{ value: 'all' as const, label: 'All', total: rows?.length ?? 0 }, ...TYPES.map((t) => ({ value: t.value, label: t.label, total: count(t.value) }))].map((c) => (
          <button key={c.value} type="button" className="btn" aria-pressed={category === c.value} onClick={() => setCategory(c.value)}>
            {c.label}
            <span>{c.total}</span>
          </button>
        ))}
      </div>
      <label className="show-pins">
        <input type="checkbox" checked={showPins} onChange={(e) => onShowPins(e.target.checked)} />
        Show temporary PINs
      </label>
      {loadFailed && (
        <p role="alert" className="field-error">
          Something went wrong. Please reload the page.
        </p>
      )}
      {rows && rows.length === 0 && <p className="empty">No people yet. Add the first person.</p>}
      {rows && rows.length > 0 && shown.length === 0 && <p className="empty">{q ? 'No one matches that name.' : 'No one in this category yet.'}</p>}
      {rows && (
        <SelectionBar
          shown={shown.map((r) => r.person)}
          selected={selected}
          onSelect={onSelect}
          onPrint={() => onDialog({ kind: 'batch', people: selectedPeople() })}
          onSchedule={() => onDialog({ kind: 'schedule', people: selectedPeople(), fromSelection: true })}
        />
      )}
      {groups.map((group) => (
        <section key={group.value}>
          <h2 className="group-title">{group.label}</h2>
          <ul className="people">
        {group.members.map(({ person, locked, tempPin }) => (
          <li key={person.id}>
            <label className="pick">
              <input type="checkbox" aria-label={`Select ${person.name}`} checked={selected.has(person.id)} onChange={() => onToggle(person.id)} />
            </label>
            <span className="avatar" aria-hidden="true" style={{ background: typeColor(person.personType) }}>{initials(person.name)}</span>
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
              <p>{person.position}</p>
              {showPins && tempPin && <p className="temp">Temporary PIN: <strong>{tempPin}</strong></p>}
            </div>
            <span className="type" style={{ color: typeColor(person.personType), background: `${typeColor(person.personType)}18` }}>{typeLabel(person.personType)}</span>
            <button type="button" className="btn" aria-label={`Manage ${person.name}`} aria-expanded={open === person.id} onClick={() => setOpen(open === person.id ? null : person.id)}>
              Manage
              <ChevronDown />
            </button>
            {open === person.id && (
            <div className="actions">
              <button type="button" className="btn" onClick={() => onEdit(person)}>
                <Pencil />
                Edit
              </button>
              <button
                type="button"
                className="btn"
                aria-label={`Schedule for ${person.name}`}
                onClick={() => onDialog({ kind: 'schedule', people: [{ person, hidden: false }], fromSelection: false })}
              >
                <CalendarDays />
                Schedule
              </button>
              <button type="button" className="btn" onClick={() => onDialog({ kind: 'newCard', person })}>
                <IdCard />
                New card
              </button>
              <button type="button" className="btn" onClick={() => onDialog({ kind: 'resetPin', person })}>
                <KeyRound />
                Reset PIN
              </button>
              {locked && (
                <button type="button" className="btn" onClick={() => onDialog({ kind: 'unlock', person })}>
                  <LockOpen />
                  Unlock
                </button>
              )}
              {tempPin && (
                <button type="button" className="btn" onClick={() => onHidePin(person.id)}>
                  <EyeOff />
                  Hide PIN
                </button>
              )}
              <button type="button" className="btn danger" onClick={() => onDialog({ kind: 'remove', person })}>
                <Trash />
                Remove
              </button>
            </div>
            )}
          </li>
        ))}
          </ul>
        </section>
      ))}
    </section>
  )
}
