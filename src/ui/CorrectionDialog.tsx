import { useState } from 'react'
import { correct, CorrectionProblem } from '../core/corrections'
import type { DayRow } from '../core/dayList'
import { SLOTS, type AppDb, type CorrectionRow, type Slot } from '../core/db'
import { dateWithDay, formatLocalTime } from '../core/time'
import { ReasonDialog } from './Dialogs'
import { SLOT_TEXT } from './types'

const KINDS: { value: CorrectionRow['kind']; label: string }[] = [
  { value: 'add', label: 'Add a missed time' },
  { value: 'replace', label: 'Change a wrong time' },
  { value: 'remove', label: 'Remove a wrong scan' },
]

/** One correction to one time of one person's day. */
export function CorrectionDialog(props: {
  db: AppDb
  row: DayRow
  date: string
  onSaved: () => Promise<void>
  onClose: () => void
  onBusy: (busy: boolean) => void
}) {
  const { db, row: { person, entries }, date, onSaved, onClose, onBusy } = props
  const [kind, setKind] = useState<CorrectionRow['kind']>('add')
  const [picked, setPicked] = useState<Slot | null>(null)
  const [time, setTime] = useState('')
  const [problem, setProblem] = useState('')

  const filled = entries.map((e) => e.slot)
  const choices = SLOTS.filter((s) => filled.includes(s) === (kind !== 'add'))
  const slot = picked && choices.includes(picked) ? picked : (choices[0] ?? null)
  const target = entries.find((e) => e.slot === slot)

  return (
    <ReasonDialog
      title="Correct times"
      person={person}
      check={() => {
        const missing = !slot ? 'There is no time to choose.' : kind !== 'remove' && !time ? 'Enter the time.' : ''
        setProblem(missing)
        return !missing
      }}
      perform={async (reason) => {
        try {
          await correct(db, { kind, personId: person.id, date, slot: slot!, time, targetId: kind === 'add' ? undefined : target?.id, reason }, new Date())
        } catch (e) {
          if (e instanceof CorrectionProblem) return setProblem(e.message)
          throw e
        }
        await onSaved()
      }}
      onClose={onClose}
      onBusy={onBusy}
    >
      <p>For {dateWithDay(date)}. The original scan is kept.</p>
      <label>
        What to do
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as CorrectionRow['kind'])
            setPicked(null)
            setProblem('')
          }}
        >
          {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
      </label>
      <label>
        Which time
        <select value={slot ?? ''} onChange={(e) => setPicked(e.target.value as Slot)} disabled={choices.length === 0}>
          {choices.map((s) => {
            const entry = entries.find((x) => x.slot === s)
            return <option key={s} value={s}>{SLOT_TEXT[s]}{entry ? ` (${formatLocalTime(new Date(entry.atUtc))})` : ''}</option>
          })}
        </select>
      </label>
      {kind !== 'remove' && (
        <label>
          Time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      )}
      {problem && <p role="alert" className="field-error">{problem}</p>}
    </ReasonDialog>
  )
}
