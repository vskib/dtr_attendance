import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { AppDb, Duty, Week } from '../core/db'
import { DEFAULT_WEEK, setSchedule, upcomingSchedules, weekOn, type UpcomingSchedule } from '../core/schedule'
import { dateInWords, toLocalDate } from '../core/time'
import { BatchPeople, type BatchPerson } from './BatchPrint'
import { Modal } from './Dialogs'
import { DutyFields, fromHours, hoursError, toHours, type Hours } from './DutyFields'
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

type Day = Hours & { on: boolean }
type Days = Day[] // same order as a saved week

const toDay = (duty: Duty | null): Day => ({ ...toHours(duty), on: duty !== null })
const toDuty = (d: Day): Duty | null => (d.on ? fromHours(d) : null)
const dayError = (d: Day): string => (d.on ? hoursError(d) : '')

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
                    <DutyFields
                      hours={day}
                      day={name}
                      onChange={(change) => edit(index, change)}
                      errorId={errors[index] ? `${fieldId}-day-${index}` : undefined}
                    />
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
