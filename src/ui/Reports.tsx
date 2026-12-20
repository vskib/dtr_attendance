import { useEffect, useState } from 'react'
import type { AppDb, PersonType } from '../core/db'
import { monthTotals, registerDay, toCsv, type RegisterRow, type Totals } from '../core/report'
import { addDays, dateWithDay, toLocalDate, weekday } from '../core/time'
import { Download, FileText, Printer } from './icons'
import { SPECIAL_TEXT, TYPES } from './types'

const hours = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`

const HEADINGS = ['Name', 'Type', 'Days present', 'Hours worked', 'Days late', 'Late (min)', 'Left early (min)', 'Undertime (min)', 'Absences', 'Overtime', 'Vacation', 'Sick', 'Emergency', 'Other leave', 'Official business', 'Holidays worked']

// time is h:mm on screen; decimal hours in the file, which a spreadsheet can add up
const cells = (t: Totals, time: (min: number) => string | number = hours): (string | number)[] => [
  t.person.name, TYPES.find((x) => x.value === t.person.personType)?.label ?? '', t.daysPresent, time(t.workedMin), t.lateDays, t.lateMin, t.earlyMin,
  t.undertimeMin, t.absences, time(t.overtimeMin), t.leave.vacation ?? 0, t.leave.sick ?? 0, t.leave.emergency ?? 0, t.leave.leave ?? 0, t.officialDays, t.holidaysWorked,
]

/** Monthly totals with a CSV file, and the printable attendance register. */
export function Reports({ db }: { db: AppDb }) {
  const today = toLocalDate(new Date())
  const [month, setMonth] = useState(today.slice(0, 7))
  const [totals, setTotals] = useState<Totals[] | null>(null)
  const [date, setDate] = useState(today)
  const [week, setWeek] = useState(false)
  const [type, setType] = useState<PersonType | 'all'>('all')
  const [days, setDays] = useState<{ date: string; rows: RegisterRow[] }[]>([])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let current = true
    setTotals(null)
    if (/^\d{4}-\d{2}$/.test(month)) monthTotals(db, month, new Date()).then((t) => current && setTotals(t), () => setFailed(true))
    return () => {
      current = false
    }
  }, [db, month])

  useEffect(() => {
    let current = true
    setDays([])
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    const first = week ? addDays(date, -((weekday(date) + 6) % 7)) : date // weeks start on Monday
    const dates = Array.from({ length: week ? 7 : 1 }, (_, i) => addDays(first, i))
    Promise.all(dates.map(async (d) => ({ date: d, rows: await registerDay(db, d, new Date(), SPECIAL_TEXT) }))).then(
      (made) => current && setDays(made),
      () => setFailed(true),
    )
    return () => {
      current = false
    }
  }, [db, date, week])

  function download() {
    const url = URL.createObjectURL(new Blob([toCsv([HEADINGS, ...(totals ?? []).map((t) => cells(t, (min) => Math.round(min / 0.6) / 100))])], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `tala-banga-totals-${month}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return (
    <section className="panel admin reports">
      <h1 tabIndex={-1} className="page-title no-print"><FileText size={30} />Reports</h1>
      {failed && <p role="alert" className="field-error no-print">Something went wrong. Please reload the page.</p>}

      <div className="no-print">
        <h2 className="group-title">Monthly totals</h2>
        <label className="dtr-month">
          Month <input type="month" value={month} min="2000-01" max="2099-12" onChange={(e) => setMonth(e.target.value)} />
        </label>
        {!totals && <p className="empty">Loading…</p>}
        {totals?.length === 0 && <p className="empty">Nothing for this month.</p>}
        {totals && totals.length > 0 && (
          <>
            <div className="tiles">
              <p>Days present<strong>{totals.reduce((n, t) => n + t.daysPresent, 0)}</strong></p>
              <p>Hours worked<strong>{hours(totals.reduce((n, t) => n + t.workedMin, 0))}</strong></p>
              <p>Days late<strong>{totals.reduce((n, t) => n + t.lateDays, 0)}</strong></p>
              <p>Absences<strong>{totals.reduce((n, t) => n + t.absences, 0)}</strong></p>
            </div>
            <div className="wide-table">
              <table>
                <thead>
                  <tr>{HEADINGS.map((h) => <th key={h}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {totals.map((t) => (
                    <tr key={t.person.id}>{cells(t).map((c, i) => <td key={i}>{c}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">Hours are shown as hours:minutes. Overtime is not taken off undertime.</p>
            <div className="actions">
              <button type="button" className="btn" onClick={download}>
                <Download />
                Download CSV
              </button>
            </div>
          </>
        )}
      </div>

      <h2 className="group-title no-print">Attendance register</h2>
      <div className="actions no-print">
        <input type="date" aria-label="Date" value={date} min="2000-01-01" max="2099-12-31" onChange={(e) => setDate(e.target.value)} />
        <select aria-label="Period" value={week ? 'week' : 'day'} onChange={(e) => setWeek(e.target.value === 'week')}>
          <option value="day">One day</option>
          <option value="week">Whole week</option>
        </select>
        <select aria-label="Category" value={type} onChange={(e) => setType(e.target.value as PersonType | 'all')}>
          <option value="all">All types</option>
          {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <button type="button" className="btn primary" onClick={() => window.print()}>
          <Printer />
          Print register
        </button>
      </div>
      <div className="register">
        {days.map((day) => (
          <div key={day.date} className="register-day">
            <h3>Barangay Banga attendance register: {dateWithDay(day.date)}</h3>
            <div className="wide-table">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Position</th>
                    <th>A.M. in</th>
                    <th>A.M. out</th>
                    <th>P.M. in</th>
                    <th>P.M. out</th>
                    <th className="signature">Signature</th>
                  </tr>
                </thead>
                <tbody>
                  {day.rows.filter((r) => type === 'all' || r.person.personType === type).map((r) => (
                    <tr key={r.person.id}>
                      <td>{r.person.name}</td>
                      <td>{r.person.position}</td>
                      {r.cells.map((c, i) => <td key={i}>{c}</td>)}
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
