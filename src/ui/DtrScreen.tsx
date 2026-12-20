import { useEffect, useState } from 'react'
import type { AppDb, Person, PersonType } from '../core/db'
import { monthDtr, type Dtr } from '../core/dtr'
import { getDtrTypes, logDtrPrinted, setDtrTypes } from '../core/dtrSettings'
import { byName, listPeople } from '../core/people'
import { toLocalDate } from '../core/time'
import { SLOT_TEXT, TYPES } from './types'
import { useAction } from './useAction'

const SLOT_LIST = ['am_in', 'am_out', 'pm_in', 'pm_out'] as const
const undertime = (min: number) => (min > 0 ? `${Math.floor(min / 60)} h ${min % 60} min` : '')
const fileName = (month: string, p?: Person) => `DTR-${month}${p ? `-${p.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}` : ''}.pdf`

/** Pick a month and people, look at their DTR, and make the Form 48 PDF. */
export function DtrScreen({ db, onBusy }: { db: AppDb; onBusy: (busy: boolean) => void }) {
  const [month, setMonth] = useState(() => toLocalDate(new Date()).slice(0, 7))
  const [types, setTypes] = useState<PersonType[] | null>(null)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [preview, setPreview] = useState<Dtr | null>(null)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const { run, busy, error } = useAction(onBusy)
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month)

  useEffect(() => {
    Promise.all([getDtrTypes(db), listPeople(db)]).then(
      ([t, rows]) => {
        setTypes(t)
        setPeople(rows.map((r) => r.person).sort(byName))
      },
      () => setFailed(true),
    )
  }, [db])
  useEffect(() => {
    setPreview(null)
    setMessage('')
  }, [month])

  const shown = people && types ? people.filter((p) => types.includes(p.personType)) : []
  const chosen = shown.filter((p) => ticked.has(p.id))

  function toggleType(t: PersonType) {
    if (!types) return
    const next = types.includes(t) ? types.filter((x) => x !== t) : [...types, t]
    setTypes(next)
    void setDtrTypes(db, next)
  }
  function toggle(id: string) {
    const next = new Set(ticked)
    if (!next.delete(id)) next.add(id)
    setTicked(next)
  }
  const open = (p: Person) => run(async () => setPreview(await monthDtr(db, p.id, month, new Date())))

  const makePdf = () =>
    run(async () => {
      const now = new Date()
      if (month >= toLocalDate(now).slice(0, 7)) return setMessage('This month is not over yet. Print it again later.')
      setMessage('')
      const dtrs = await Promise.all(chosen.map((p) => monthDtr(db, p.id, month, now)))
      const { buildDtrPdf } = await import('./dtrPdf')
      buildDtrPdf(dtrs).save(fileName(month, chosen.length === 1 ? chosen[0] : undefined)) // nothing is logged if this throws
      await logDtrPrinted(db, chosen.map((p) => p.id), month, now)
    })

  return (
    <section className="panel admin">
      <h1 tabIndex={-1} className="page-title">DTR</h1>
      <label className="dtr-month">
        Month <input type="month" value={month} min="2000-01" max="2099-12" onChange={(e) => setMonth(e.target.value)} />
      </label>
      <fieldset className="dtr-types">
        <legend>Who gets a DTR</legend>
        {TYPES.map((t) => (
          <label key={t.value}>
            <input type="checkbox" checked={types?.includes(t.value) ?? false} disabled={!types} onChange={() => toggleType(t.value)} /> {t.label}
          </label>
        ))}
      </fieldset>
      {failed && <p role="alert" className="field-error">Something went wrong. Please reload the page.</p>}
      {people && shown.length === 0 && <p className="empty">No one to show. Tick a type above.</p>}
      <ul className="day-list">
        {shown.map((p) => (
          <li key={p.id} className="dtr-person">
            <label>
              <input type="checkbox" checked={ticked.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.name}`} />
            </label>
            <button type="button" className="btn link" disabled={!validMonth || busy} onClick={() => void open(p)}>{p.name}</button>
          </li>
        ))}
      </ul>
      <div className="actions">
        <button type="button" className="btn primary" disabled={!validMonth || busy || chosen.length === 0} onClick={() => void makePdf()}>
          Make PDF ({chosen.length})
        </button>
      </div>
      {message && <p role="alert" className="notice">{message}</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
      {preview && (
        <div className="dtr-preview">
          <h2 className="group-title">{preview.person.name}: {preview.month}</h2>
          <p className="hint">Official hours: {preview.hours}</p>
          <table>
            <thead>
              <tr>
                <th>Day</th>
                {SLOT_LIST.map((s) => <th key={s}>{SLOT_TEXT[s]}</th>)}
                <th>Undertime</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((r) => (
                <tr key={r.day}>
                  <td>{r.day}{r.missingScan ? '*' : ''}{r.offSchedule ? '#' : ''}</td>
                  {SLOT_LIST.map((s) => <td key={s}>{r.times[s] ?? ''}</td>)}
                  <td>{undertime(r.undertimeMin)}</td>
                  <td>{r.word}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><th colSpan={5}>Total</th><td colSpan={2}>{undertime(preview.totalUndertimeMin) || '0 min'}</td></tr>
            </tfoot>
          </table>
          {preview.rows.some((r) => r.missingScan) && <p className="hint">* A scan is missing. Undertime may be incomplete.</p>}
          {preview.rows.some((r) => r.offSchedule) && <p className="hint"># Not on regular schedule.</p>}
        </div>
      )}
    </section>
  )
}
