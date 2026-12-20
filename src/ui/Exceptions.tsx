import { useEffect, useState } from 'react'
import type { AppDb } from '../core/db'
import { DAYS_BACK, listExceptions, type Exception, type ExceptionKind } from '../core/exceptions'
import { dateWithDay } from '../core/time'
import { TriangleAlert } from './icons'
import { SLOT_TEXT } from './types'

const KIND_TEXT: Record<ExceptionKind, string> = {
  missing: 'Missing scan',
  absent: 'Absent',
  clock: 'Clock went back',
  double: 'Two times in one slot',
  waiting: 'Waiting for approval',
  rejected: 'Correction rejected',
  changed: 'DTR changed after approval',
}

/** One list of everything that needs a look. `onOpen` shows that day's attendance. */
export function Exceptions({ db, onOpen }: { db: AppDb; onOpen: (date: string) => void }) {
  const [rows, setRows] = useState<Exception[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [kind, setKind] = useState<ExceptionKind | 'all'>('all')
  useEffect(() => {
    listExceptions(db, new Date()).then(setRows, () => setFailed(true))
  }, [db])

  const shown = rows?.filter((r) => kind === 'all' || r.kind === kind) ?? []
  const kinds = (Object.keys(KIND_TEXT) as ExceptionKind[]).filter((k) => rows?.some((r) => r.kind === k))
  return (
    <section className="panel admin">
      <h1 tabIndex={-1} className="page-title"><TriangleAlert size={30} />Exceptions</h1>
      <p className="hint">The last {DAYS_BACK} days.</p>
      {failed && <p role="alert" className="field-error">Something went wrong. Please reload the page.</p>}
      {!rows && !failed && <p className="empty">Loading…</p>}
      {rows?.length === 0 && <p className="empty">Nothing needs attention.</p>}
      {kinds.length > 1 && (
        <div className="categories" role="group" aria-label="Kind">
          {(['all', ...kinds] as const).map((k) => (
            <button key={k} type="button" className="btn" aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === 'all' ? 'All' : KIND_TEXT[k]}
              <span>{k === 'all' ? rows!.length : rows!.filter((r) => r.kind === k).length}</span>
            </button>
          ))}
        </div>
      )}
      <ul className="people">
        {shown.map((r, i) => (
          <li key={i}>
            <div className="who">
              <h3>{r.person}</h3>
              <p>
                {dateWithDay(r.date)}
                {r.slots.length > 0 && `: ${r.slots.map((s) => SLOT_TEXT[s]).join(', ')}`}
                {r.text && `. ${r.text}`}
              </p>
            </div>
            <span className="tag">{KIND_TEXT[r.kind]}</span>
            <button type="button" className="btn" onClick={() => onOpen(r.date)}>Open day</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
