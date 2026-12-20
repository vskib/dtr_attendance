import { useCallback, useEffect, useRef, useState } from 'react'
import { listDay, type DayRow } from '../core/dayList'
import type { AppDb, PersonType } from '../core/db'
import { addDays, dateWithDay, formatLocalTime, toLocalDate } from '../core/time'
import { CorrectionDialog } from './CorrectionDialog'
import { ChangeDutyDialog, NoteDialog } from './DayDialogs'
import { dayLabels, dutyText } from './dayLabels'
import { SpecialDayDialog } from './SpecialDayDialog'
import { SLOT_TEXT, TYPES } from './types'
import { useDialog } from './useDialog'
import { CalendarCheck } from './icons'

type List = { date: string; now: Date; rows: DayRow[] } // now = when it was read
type RowDialog = { kind: 'duty' | 'note' | 'times'; row: DayRow; date: string }
type DayDialog = RowDialog | { kind: 'special'; date: string }

/** Everyone's attendance on one day, starting with today. */
export function Attendance({ db, onBusy, canEdit, initialDate }: { db: AppDb; onBusy: (busy: boolean) => void; canEdit: boolean; initialDate?: string }) {
  const [date, setDate] = useState(() => initialDate ?? toLocalDate(new Date()))
  const [typed, setTyped] = useState(date) // the date field, which can be unfinished
  const [list, setList] = useState<List | null>(null)
  const [failed, setFailed] = useState(false)
  const chosen = useRef<string | null>(initialDate ?? null) // null = today, whatever date that is when the list is read
  const latest = useRef(0)
  const title = useRef<HTMLHeadingElement>(null)
  const [category, setCategory] = useState<PersonType | 'all'>('all')
  const { dialog, open, close } = useDialog<DayDialog>(() => title.current)

  const load = useCallback(async () => {
    const id = ++latest.current // an older, slower read is ignored
    const now = new Date()
    const day = chosen.current ?? toLocalDate(now)
    setDate(day)
    setTyped(day)
    setFailed(false)
    try {
      const rows = await listDay(db, day, now)
      if (id === latest.current) setList({ date: day, now, rows })
    } catch {
      if (id === latest.current) setFailed(true)
    }
  }, [db])

  useEffect(() => {
    void load()
    const onVisible = () => {
      if (!document.hidden) void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  function show(day: string) {
    chosen.current = day === toLocalDate(new Date()) ? null : day
    void load()
  }

  const current = list?.date === date ? list : null // never the rows of another date
  const count = (type: PersonType) => current?.rows.filter((r) => r.person.personType === type).length ?? 0
  // in each group, people on duty come first
  const groups = TYPES.filter((t) => category === 'all' || category === t.value)
    .map((t) => ({ ...t, rows: (current?.rows ?? []).filter((r) => r.person.personType === t.value).sort((a, b) => Number(a.result.status === 'off') - Number(b.result.status === 'off')) }))
    .filter((g) => g.rows.length > 0)
  const item = (row: DayRow) => (
    <PersonDay key={row.person.id} row={row} list={current!} canEdit={canEdit} onOpen={(kind) => open({ kind, row, date })} />
  )
  const dialogProps = dialog && {
    db,
    date: dialog.date,
    onBusy,
    onClose: close,
    onSaved: async () => {
      await load()
      close()
    },
  }

  return (
    <section className="panel admin">
      <div className="toolbar">
        <h1 ref={title} tabIndex={-1} className="page-title"><CalendarCheck size={30} />Attendance</h1>
        <div className="day-picker">
          <button type="button" className="btn" onClick={() => show(addDays(date, -1))}>
            Previous day
          </button>
          <input
            type="date"
            aria-label="Date"
            min="2000-01-01"
            max="2099-12-31"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              // while the year is being typed, the field holds years like 0002
              if (e.target.value && e.target.validity.valid) show(e.target.value)
            }}
            onBlur={() => setTyped(date)}
          />
          <button type="button" className="btn" onClick={() => show(addDays(date, 1))}>
            Next day
          </button>
          {canEdit && (
            <button type="button" className="btn" onClick={() => open({ kind: 'special', date })}>
              Special day
            </button>
          )}
        </div>
      </div>
      <h2 className="day-title" aria-live="polite" aria-atomic="true">
        {dateWithDay(date)}
      </h2>
      <div className="categories" role="group" aria-label="Category">
        {[{ value: 'all' as const, label: 'All', total: current?.rows.length ?? 0 }, ...TYPES.map((t) => ({ value: t.value, label: t.label, total: count(t.value) }))].map((c) => (
          <button key={c.value} type="button" className="btn" aria-pressed={category === c.value} onClick={() => setCategory(c.value)}>
            {c.label}
            <span>{c.total}</span>
          </button>
        ))}
      </div>
      {failed && (
        <p role="alert" className="field-error">
          Something went wrong. Please reload the page.
        </p>
      )}
      {!current && !failed && <p className="empty">Loading…</p>}
      {current?.rows.length === 0 && <p className="empty">No one had been added yet on this day.</p>}
      {current && current.rows.length > 0 && groups.length === 0 && <p className="empty">No one in this category on this day.</p>}
      {groups.map((group) => (
        <section key={group.value}>
          <h2 className="group-title">{group.label}</h2>
          <ul className="day-list">{group.rows.map(item)}</ul>
        </section>
      ))}
      {dialogProps && dialog.kind === 'duty' && <ChangeDutyDialog {...dialogProps} row={dialog.row} />}
      {dialogProps && dialog.kind === 'note' && <NoteDialog {...dialogProps} row={dialog.row} />}
      {dialogProps && dialog.kind === 'times' && <CorrectionDialog {...dialogProps} row={dialog.row} />}
      {dialogProps && dialog.kind === 'special' && <SpecialDayDialog {...dialogProps} />}
    </section>
  )
}

function PersonDay({ row, list, canEdit, onOpen }: { row: DayRow; list: List; canEdit: boolean; onOpen: (kind: RowDialog['kind']) => void }) {
  const { person, day, entries, result, note, special } = row
  return (
    <li>
      <div className="who">
        <h3>{person.name}</h3>
        <p>{person.position}</p>
        <p>{result.status === 'off' ? 'No duty' : dutyText(day.duty)}</p>
      </div>
      <dl className="scans">
        {entries.map((e) => (
          <div key={e.id}>
            <dt>{SLOT_TEXT[e.slot]}</dt>
            <dd>
              {formatLocalTime(new Date(e.atUtc))}
              {e.type === 'manual' && (e.correction === 'waiting' ? ' (by hand, waiting)' : ' (by hand)')}
            </dd>
          </div>
        ))}
      </dl>
      <div className="day-notes">
        {dayLabels(row, list.date, list.now).map(({ text, tone }) => (
          <span key={text} data-testid="label" className={`tag ${tone}`}>
            {text}
          </span>
        ))}
        {special && <p>{special.reason}</p>}
        {day.reason && <p>Duty changed: {day.reason}</p>}
        {note && <p>Note: {note}</p>}
      </div>
      <div className="actions" hidden={!canEdit}>
        <button type="button" className="btn" aria-label={`Change duty for ${person.name}`} onClick={() => onOpen('duty')}>
          Change duty
        </button>
        <button type="button" className="btn" aria-label={`Note for ${person.name}`} onClick={() => onOpen('note')}>
          Note
        </button>
        <button type="button" className="btn" aria-label={`Correct times for ${person.name}`} onClick={() => onOpen('times')}>
          Correct times
        </button>
      </div>
    </li>
  )
}
