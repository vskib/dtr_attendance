import { useEffect, useState } from 'react'
import type { AppDb, Person, PersonType } from '../core/db'
import { monthDtr, type Dtr } from '../core/dtr'
import { approveDtr, dtrStatus, type DtrStatus } from '../core/dtrApproval'
import { getDtrTypes, logDtrPrinted, setDtrTypes } from '../core/dtrSettings'
import { byName, listPeople } from '../core/people'
import { getActor } from '../core/actor'
import { toLocalDate } from '../core/time'
import { SLOT_TEXT, TYPES } from './types'
import { useAction } from './useAction'
import { ClipboardCheck, FileDown, FileText } from './icons'

const SLOT_LIST = ['am_in', 'am_out', 'pm_in', 'pm_out'] as const
const undertime = (min: number) => (min > 0 ? `${Math.floor(min / 60)} h ${min % 60} min` : '')
const fileName = (month: string, p?: Person) => `DTR-${month}${p ? `-${p.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}` : ''}.pdf`

/** Pick a month and people, look at their DTR, and make the Form 48 PDF. */
const STATUS_TEXT: Record<DtrStatus['kind'], string> = {
  approved: 'Approved',
  changed: 'Changed after approval. It needs to be approved again.',
  waiting: 'Corrections are waiting for approval.',
  none: 'Not approved yet.',
}

export function DtrScreen({ db, onBusy }: { db: AppDb; onBusy: (busy: boolean) => void }) {
  const [month, setMonth] = useState(() => toLocalDate(new Date()).slice(0, 7))
  const [types, setTypes] = useState<PersonType[] | null>(null)
  const [people, setPeople] = useState<Person[] | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [preview, setPreview] = useState<Dtr | null>(null)
  const [status, setStatus] = useState<DtrStatus | null>(null)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const { run, busy, error } = useAction(onBusy)
  const canApprove = getActor()?.roles.includes('approver') ?? true // true in test mode
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month)

  useEffect(() => {
    Promise.all([getDtrTypes(db), listPeople(db, true)]).then(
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

  // someone removed stays listed for the months they worked in
  const shown = people && types ? people.filter((p) => types.includes(p.personType) && (!p.removedAtUtc || toLocalDate(new Date(p.removedAtUtc)).slice(0, 7) >= month)) : []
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
  const show = async (personId: string) => {
    const dtr = await monthDtr(db, personId, month, new Date())
    setStatus(await dtrStatus(db, dtr))
    setPreview(dtr)
  }
  const open = (p: Person) => run(() => show(p.id))

  const approve = () =>
    run(async () => {
      setMessage('')
      for (const p of chosen) {
        const problem = await approveDtr(db, p.id, month, new Date())
        if (problem) return setMessage(`${p.name}: ${problem}`)
      }
      setMessage(`Approved: ${chosen.length}.`)
      if (preview) await show(preview.person.id)
    })

  const makePdf = () =>
    run(async () => {
      const now = new Date()
      if (month >= toLocalDate(now).slice(0, 7)) return setMessage('This month is not over yet. Print it again later.')
      setMessage('')
      const dtrs = await Promise.all(chosen.map((p) => monthDtr(db, p.id, month, now)))
      const signed = new Map<string, { name: string; date: string }>()
      for (const d of dtrs) {
        const s = await dtrStatus(db, d)
        if (s.kind === 'approved') signed.set(d.person.id, { name: s.byName, date: toLocalDate(new Date(s.atUtc)) })
      }
      const { buildDtrPdf } = await import('./dtrPdf')
      buildDtrPdf(dtrs, signed).save(fileName(month, chosen.length === 1 ? chosen[0] : undefined)) // nothing is logged if this throws
      await logDtrPrinted(db, chosen.map((p) => p.id), month, now)
    })

  return (
    <section className="panel admin">
      <h1 tabIndex={-1} className="page-title"><FileText size={30} />DTR</h1>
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
      {people && shown.length === 0 && <p className="empty">No one to show. Tick a type above, or add people first.</p>}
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
          <FileDown />
          Make PDF ({chosen.length})
        </button>
        {canApprove && (
          <button type="button" className="btn" disabled={!validMonth || busy || chosen.length === 0} onClick={() => void approve()}>
            <ClipboardCheck />
            Approve ({chosen.length})
          </button>
        )}
      </div>
      {message && <p role="alert" className="notice">{message}</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
      {preview && (
        <div className="dtr-preview">
          <h2 className="group-title">{preview.person.name}: {preview.month}</h2>
          <p className="hint">Official hours: {preview.hours}</p>
          {status && <p className="hint">{STATUS_TEXT[status.kind]}</p>}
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
