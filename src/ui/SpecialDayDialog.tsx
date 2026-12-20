import { useEffect, useRef, useState } from 'react'
import type { AppDb, Person, SpecialKind } from '../core/db'
import { listPeople } from '../core/people'
import { EVERYONE, setSpecialDays, specialsOn, type Special } from '../core/specialDays'
import { addDays } from '../core/time'
import { ReasonDialog } from './Dialogs'
import { SPECIAL_TEXT } from './types'

type Existing = Special & { personId: string }
const KINDS: SpecialKind[] = ['holiday', 'vacation', 'sick', 'emergency', 'field', 'leave']
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d)

/** Marks a holiday, leave or field duty, or removes one that is on the date shown. */
export function SpecialDayDialog(props: {
  db: AppDb
  date: string
  onSaved: () => Promise<void>
  onClose: () => void
  onBusy: (busy: boolean) => void
}) {
  const { db, date, onSaved, onClose, onBusy } = props
  const [people, setPeople] = useState<Person[]>([])
  const [existing, setExisting] = useState<Existing[]>([])
  const [removing, setRemoving] = useState<Existing | null>(null)
  const [kind, setKind] = useState<SpecialKind>('holiday')
  const [from, setFrom] = useState(date)
  const [to, setTo] = useState(date)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [problem, setProblem] = useState('')
  const first = useRef<HTMLSelectElement>(null)
  const fromField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let current = true
    Promise.all([listPeople(db), specialsOn(db, date)]).then(
      ([all, found]) => {
        if (!current) return
        setPeople(all.map((r) => r.person))
        setExisting(found)
      },
      () => current && setProblem('Something went wrong. Please close this and try again.'),
    )
    return () => {
      current = false
    }
  }, [db, date])

  const nameOf = (id: string) => (id === EVERYONE ? 'Everyone' : people.find((p) => p.id === id)?.name ?? '')

  function check() {
    let found = ''
    if (!isDate(from) || !isDate(to)) found = 'Enter both dates.'
    else if (to < from) found = 'The last date must not be before the first.'
    else if (to > addDays(from, 365)) found = 'Choose at most 366 days.'
    else if (!removing && kind !== 'holiday' && chosen.size === 0) found = 'Choose at least one person.'
    setProblem(found)
    return !found
  }

  function toggle(id: string) {
    const next = new Set(chosen)
    if (!next.delete(id)) next.add(id)
    setChosen(next)
    setProblem('')
  }

  async function perform(reason: string) {
    if (removing) {
      const who = removing.personId === EVERYONE ? 'everyone' : [removing.personId]
      await setSpecialDays(db, who, from, to, null, reason, new Date())
    } else {
      await setSpecialDays(db, kind === 'holiday' ? 'everyone' : [...chosen], from, to, kind, reason, new Date())
    }
    await onSaved()
  }

  return (
    <ReasonDialog
      key={removing ? 'remove' : 'set'}
      title={removing ? 'Remove special day' : 'Set special day'}
      startAt={removing ? fromField : first}
      check={check}
      perform={perform}
      onClose={onClose}
      onBusy={onBusy}
    >
      {removing ? (
        <p>
          {SPECIAL_TEXT[removing.kind]} for {nameOf(removing.personId)}: {removing.reason}
        </p>
      ) : (
        <>
          {existing.length > 0 && (
            <ul className="batch-people" tabIndex={0} aria-label="Already set on this day">
              {existing.map((s) => (
                <li key={s.personId}>
                  <div>
                    <strong>
                      {SPECIAL_TEXT[s.kind]}: {nameOf(s.personId)}
                    </strong>
                    <p>{s.reason}</p>
                  </div>
                  <button
                    type="button"
                    className="btn danger"
                    aria-label={`Remove ${SPECIAL_TEXT[s.kind]} for ${nameOf(s.personId)}`}
                    onClick={() => {
                      setRemoving(s)
                      setFrom(date)
                      setTo(date)
                      setProblem('')
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label>
            Kind
            <select
              ref={first}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as SpecialKind)
                setProblem('')
              }}
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {SPECIAL_TEXT[k]}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <div className="times">
        <label>
          From
          <input ref={fromField} type="date" min="2000-01-01" max="2099-12-31" value={from} onChange={(e) => (setFrom(e.target.value), setProblem(''))} />
        </label>
        <label>
          To
          <input type="date" min="2000-01-01" max="2099-12-31" value={to} onChange={(e) => (setTo(e.target.value), setProblem(''))} />
        </label>
      </div>
      {!removing && kind === 'holiday' && <p className="hint">A holiday is for everyone.</p>}
      {!removing && kind !== 'holiday' && (
        <ul className="batch-people" aria-label="People">
          {people.map((p) => (
            <li key={p.id}>
              <label className="pick">
                <input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} />
                {p.name}
              </label>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p role="alert" className="field-error">
          {problem}
        </p>
      )}
    </ReasonDialog>
  )
}
