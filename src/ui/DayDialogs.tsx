import { useId, useRef, useState, type FormEvent } from 'react'
import type { DayRow } from '../core/dayList'
import type { AppDb } from '../core/db'
import { changeDuty, setNote } from '../core/schedule'
import { dateWithDay } from '../core/time'
import { dutyText } from './dayLabels'
import { Modal, ReasonDialog } from './Dialogs'
import { DutyFields, fromHours, hoursError, toHours } from './DutyFields'
import { useAction } from './useAction'

interface Props {
  db: AppDb
  row: DayRow
  date: string
  onSaved: () => Promise<void>
  onClose: () => void
  onBusy: (busy: boolean) => void
}

/** Gives one person duty on one date, or takes it off, with a reason. */
export function ChangeDutyDialog({ db, row: { person, day }, date, onSaved, onClose, onBusy }: Props) {
  const errorId = useId()
  const [off, setOff] = useState(false)
  const [hours, setHours] = useState(() => toHours(day.duty))
  const [problem, setProblem] = useState('')
  const first = useRef<HTMLInputElement>(null)
  const fields = useRef<HTMLDivElement>(null)

  function check() {
    const found = off ? '' : hoursError(hours)
    setProblem(found)
    if (found) fields.current?.querySelector<HTMLElement>("input[type='time']")?.focus()
    return !found
  }

  return (
    <ReasonDialog
      title="Change duty"
      person={person}
      startAt={first}
      check={check}
      perform={async (reason) => {
        await changeDuty(db, [person.id], date, off ? null : fromHours(hours), reason, new Date())
        await onSaved()
      }}
      onClose={onClose}
      onBusy={onBusy}
    >
      <p>For {dateWithDay(date)} only.</p>
      <p>Current duty: {dutyText(day.duty)}</p>
      <label className="pick">
        <input
          ref={first}
          type="checkbox"
          checked={off}
          onChange={(e) => {
            setOff(e.target.checked)
            setProblem('')
          }}
        />
        No duty this day
      </label>
      {!off && (
        <div ref={fields}>
          <DutyFields
            hours={hours}
            onChange={(change) => {
              setHours({ ...hours, ...change })
              setProblem('')
            }}
            errorId={problem ? errorId : undefined}
          />
        </div>
      )}
      {problem && (
        <p id={errorId} role="alert" className="field-error">
          {problem}
        </p>
      )}
    </ReasonDialog>
  )
}

/** The officer's note for one person's day. */
export function NoteDialog({ db, row: { person, note }, date, onSaved, onClose, onBusy }: Props) {
  const titleId = useId()
  const hintId = useId()
  const [text, setText] = useState(note)
  const { run, busy, error } = useAction(onBusy)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (text.trim() === note) return onClose() // notes are only ever added, so do not add the same one again
    void run(async () => {
      await setNote(db, person.id, date, text, new Date())
      await onSaved()
    })
  }

  return (
    <Modal titleId={titleId} busy={busy} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <h2 id={titleId}>Note</h2>
        <h3>{person.name}</h3>
        <p>{dateWithDay(date)}</p>
        <label>
          Note
          <input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} aria-describedby={hintId} />
        </label>
        <p id={hintId} className="hint">Leave it empty to clear the note.</p>
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            Save note
          </button>
        </div>
      </form>
    </Modal>
  )
}
