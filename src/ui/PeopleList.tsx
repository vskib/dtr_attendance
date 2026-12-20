import type { Person } from '../core/db'
import { SelectionBar, type BatchPerson } from './BatchPrint'
import { LockKeyhole, Plus, CalendarDays, IdCard, KeyRound, LockOpen, ShieldCheck, Users } from './icons'
import { typeLabel } from './types'

export type Row = { person: Person; locked: boolean }
export type Dialog =
  | { kind: 'newCard' | 'resetPin' | 'unlock'; person: Person }
  | { kind: 'batch'; people: BatchPerson[] }
  | { kind: 'schedule'; people: BatchPerson[]; fromSelection: boolean }
  | { kind: 'check' }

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
  onDialog: (dialog: Dialog) => void
}) {
  const { rows, loadFailed, query, onQuery, selected, onSelect, onToggle, onAdd, onDialog } = props
  const q = query.trim().toLowerCase()
  const shown = rows?.filter((r) => r.person.name.toLowerCase().includes(q)) ?? []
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
          onSelect={onSelect}
          onPrint={() => onDialog({ kind: 'batch', people: selectedPeople() })}
          onSchedule={() => onDialog({ kind: 'schedule', people: selectedPeople(), fromSelection: true })}
        />
      )}
      <ul>
        {shown.map(({ person, locked }) => (
          <li key={person.id}>
            <label className="pick">
              <input type="checkbox" aria-label={`Select ${person.name}`} checked={selected.has(person.id)} onChange={() => onToggle(person.id)} />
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
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
