import type { Duty } from '../core/db'
import { dutyProblem } from '../core/schedule'

/** The hours of one duty day as typed in a form. */
export type Hours = { start: string; end: string; hasBreak: boolean; breakStart: string; breakEnd: string }

const OFFICE_HOURS: Hours = { start: '08:00', end: '17:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:00' }

/** A day with no duty gets the usual hours, so the form starts from them. */
export function toHours(duty: Duty | null): Hours {
  if (!duty) return OFFICE_HOURS
  const [first, second] = duty
  if (!second) return { ...OFFICE_HOURS, start: first.start, end: first.end, hasBreak: false }
  return { start: first.start, end: second.end, hasBreak: true, breakStart: first.end, breakEnd: second.start }
}

export function fromHours(h: Hours): Duty {
  if (!h.hasBreak) return [{ start: h.start, end: h.end }]
  return [{ start: h.start, end: h.breakStart }, { start: h.breakEnd, end: h.end }]
}

/** A sentence for the form, or '' when the hours are fine. */
export function hoursError(h: Hours): string {
  const problem = dutyProblem(fromHours(h))
  return problem ? `${problem[0].toUpperCase()}${problem.slice(1)}.` : ''
}

/** Start, End and the break. `day` is added to the spoken names where a form has these fields for several days. */
export function DutyFields(props: {
  hours: Hours
  onChange: (change: Partial<Hours>) => void
  day?: string
  errorId?: string // the element that says what is wrong, while something is
}) {
  const { hours, onChange, day, errorId } = props
  const spoken = (label: string) => (day ? `${day} ${label.toLowerCase()}` : label)
  const time = (label: string, key: 'start' | 'end' | 'breakStart' | 'breakEnd') => (
    <label>
      {label}
      <input
        type="time"
        aria-label={spoken(label)}
        value={hours[key]}
        onChange={(e) => onChange({ [key]: e.target.value })}
        aria-invalid={!!errorId}
        aria-describedby={errorId}
      />
    </label>
  )
  return (
    <>
      <div className="times">
        {time('Start', 'start')}
        {time('End', 'end')}
      </div>
      <label className="pick">
        <input type="checkbox" aria-label={spoken('Break')} checked={hours.hasBreak} onChange={(e) => onChange({ hasBreak: e.target.checked })} />
        Break
      </label>
      {hours.hasBreak && (
        <div className="times">
          {time('Break start', 'breakStart')}
          {time('Break end', 'breakEnd')}
        </div>
      )}
    </>
  )
}
