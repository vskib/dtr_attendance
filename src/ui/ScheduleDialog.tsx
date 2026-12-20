import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { AppDb, Duty, Week } from '../core/db'
import { DEFAULT_WEEK, dutyProblem, setSchedule, upcomingSchedules, weekOn, type UpcomingSchedule } from '../core/schedule'
import { toLocalDate } from '../core/time'
import { BatchPeople, type BatchPerson } from './BatchPrint'
import { Modal } from './Dialogs'
import { useAction } from './useAction'

// index = day of the week in a saved week, 0 = Sunday; shown Monday first
const DAYS = [
  { index: 1, name: 'Monday' },
  { index: 2, name: 'Tuesday' },
  { index: 3, name: 'Wednesday' },
  { index: 4, name: 'Thursday' },
  { index: 5, name: 'Friday' },
  { index: 6, name: 'Saturday' },
  { index: 0, name: 'Sunday' },
]
const MONDAY = 1

type Hours = { start: string; end: string; hasBreak: boolean; breakStart: string; breakEnd: string }
type Day = Hours & { on: boolean }
type Days = Day[] // same order as a saved week

/** A day off still holds the usual hours, so ticking it starts from them. */
const OFFICE_HOURS: Hours = { start: '08:00', end: '17:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:00' }

function toDay(duty: Duty | null): Day {
  if (!duty) return { ...OFFICE_HOURS, on: false }
  const [first, second] = duty
  if (!second) return { ...OFFICE_HOURS, on: true, start: first.start, end: first.end, hasBreak: false }
  return { on: true, start: first.start, end: second.end, hasBreak: true, breakStart: first.end, breakEnd: second.start }
}

function toDuty(d: Day): Duty | null {
  if (!d.on) return null
  if (!d.hasBreak) return [{ start: d.start, end: d.end }]
  return [{ start: d.start, end: d.breakStart }, { start: d.breakEnd, end: d.end }]
}

function dayError(d: Day): string {
  const duty = toDuty(d)
  const problem = duty && dutyProblem(duty)
  return problem ? `${problem[0].toUpperCase()}${problem.slice(1)}.` : ''
}

/** '2027-01-04' -> 'January 4, 2027', whatever the time zone of the device */
const dateInWords = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })

/** False while the officer is still typing the date, and for a past one. */
const canStartOn = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= toLocalDate(new Date())

/** Sets the weekly duty of one person, or of everyone selected. */
export function ScheduleDialog(props: {
  db: AppDb
  people: BatchPerson[]
  onSaved: () => void
  onClose: () => void
  onBusy: (busy: boolean) => void
}) {
  const { db, people, onSaved, onClose, onBusy } = props
  const single = people.length === 1
  const titleId = useId()
  const fieldId = useId()
  const [from, setFrom] = useState(() => toLocalDate(new Date()))
  const [badDate, setBadDate] = useState(false)
  const [days, setDays] = useState<Days | null>(() => (single ? null : DEFAULT_WEEK.map(toDay)))
  const [errors, setErrors] = useState<Record<number, string>>({})
  const [upcoming, setUpcoming] = useState<UpcomingSchedule[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const edited = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const dateField = useRef<HTMLInputElement>(null)
  const { run, busy, error } = useAction(onBusy)
  // after the dialog opens, which focuses its first control: that can be the list of people
  useEffect(() => dateField.current?.focus(), [])

  // One person's form shows the week in force on the chosen date, until the officer changes something in it.
  useEffect(() => {
    if (!canStartOn(from)) return setUpcoming([])
    let current = true
    const ids = people.map((p) => p.person.id)
    async function load() {
      const week: Week | null = single && !edited.current ? await weekOn(db, ids[0], from) : null
      const later = await upcomingSchedules(db, ids, from)
      if (!current) return
      if (week && !edited.current) {
        setDays(week.map(toDay))
        setErrors({})
      }
      setUpcoming(later)
      setLoadFailed(false)
    }
    load().catch(() => current && setLoadFailed(true))
    return () => {
      current = false
    }
  }, [db, people, single, from])

  function edit(index: number, change: Partial<Day>) {
    edited.current = true
    setDays((all) => all && all.map((d, i) => (i === index ? { ...d, ...change } : d)))
    setErrors((e) => ({ ...e, [index]: '' }))
  }

  function copyMonday() {
    edited.current = true
    setDays((all) => all && all.map((d) => (d.on ? { ...all[MONDAY] } : d)))
    setErrors({})
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!days) return
    const dateOk = canStartOn(from)
    const found = days.map(dayError)
    setBadDate(!dateOk)
    setErrors({ ...found })
    if (!dateOk) return dateField.current?.focus()
    const bad = DAYS.find((d) => found[d.index])
    if (bad) return form.current?.querySelector<HTMLElement>(`[data-day='${bad.index}'] input[type='time']`)?.focus()
    const week = days.map(toDuty)
    void run(async () => {
      await setSchedule(db, people.map((p) => p.person.id), week, from, new Date())
      onSaved()
    })
  }

  function timeField(index: number, label: string, name: string, key: 'start' | 'end' | 'breakStart' | 'breakEnd', day: Day) {
    return (
      <label>
        {label}
        <input
          type="time"
          aria-label={`${name} ${label.toLowerCase()}`}
          value={day[key]}
          onChange={(e) => edit(index, { [key]: e.target.value })}
          aria-invalid={!!errors[index]}
          aria-describedby={errors[index] ? `${fieldId}-day-${index}` : undefined}
        />
      </label>
    )
  }

  const waiting = new Set(upcoming.map((u) => u.personId)).size
  return (
    <Modal titleId={titleId} busy={busy} onClose={onClose} className="schedule">
      <form ref={form} onSubmit={submit} noValidate>
        <h2 id={titleId}>{single ? 'Schedule' : 'Set schedule'}</h2>
        {single && !people[0].hidden ? (
          <h3>{people[0].person.name}</h3>
        ) : (
          <>
            {!single && <p>This replaces the schedule of everyone listed.</p>}
            <BatchPeople people={people} label="People who will get this schedule" />
          </>
        )}
        <div className="applies">
          <label>
            Applies from
            <input
              ref={dateField}
              type="date"
              min={toLocalDate(new Date())}
              max="9999-12-31"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value)
                setBadDate(false)
              }}
              aria-invalid={badDate}
              aria-describedby={`${badDate ? `${fieldId}-date ` : ''}${fieldId}-past`}
            />
          </label>
          <p id={`${fieldId}-past`} className="hint">Past days keep their old schedule.</p>
        </div>
        {badDate && (
          <p id={`${fieldId}-date`} role="alert" className="field-error">
            Choose today or a later date.
          </p>
        )}
        <div role="status" className="upcoming">
          {single
            ? upcoming.map((u) => <p key={u.from}>Already saved: a different schedule starts on {dateInWords(u.from)}.</p>)
            : waiting > 0 && (
                <p>
                  {waiting === 1 ? '1 person already has a schedule that starts later.' : `${waiting} people already have a schedule that starts later.`}
                </p>
              )}
        </div>
        {loadFailed && (
          <p role="alert" className="field-error">
            Something went wrong. Please close this and try again.
          </p>
        )}
        {days &&
          DAYS.map(({ index, name }) => {
            const day = days[index]
            return (
              <Fragment key={index}>
                <div className="day" data-day={index}>
                  <label className="pick">
                    <input type="checkbox" checked={day.on} onChange={(e) => edit(index, { on: e.target.checked })} />
                    {name}
                  </label>
                  {day.on ? (
                    <>
                      <div className="times">
                        {timeField(index, 'Start', name, 'start', day)}
                        {timeField(index, 'End', name, 'end', day)}
                      </div>
                      <label className="pick">
                        <input
                          type="checkbox"
                          aria-label={`${name} break`}
                          checked={day.hasBreak}
                          onChange={(e) => edit(index, { hasBreak: e.target.checked })}
                        />
                        Break
                      </label>
                      {day.hasBreak && (
                        <div className="times">
                          {timeField(index, 'Break start', name, 'breakStart', day)}
                          {timeField(index, 'Break end', name, 'breakEnd', day)}
                        </div>
                      )}
                    </>
                  ) : (
                    <span className="hint">No duty</span>
                  )}
                  {errors[index] && (
                    <p id={`${fieldId}-day-${index}`} role="alert" className="field-error">
                      {errors[index]}
                    </p>
                  )}
                </div>
                {index === MONDAY && (
                  <button type="button" className="btn copy" onClick={copyMonday} disabled={!day.on}>
                    Copy Monday to all ticked days
                  </button>
                )}
              </Fragment>
            )
          })}
        <div className="save-bar">
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={busy || !days}>
              Save schedule
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
