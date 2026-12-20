import type { DayRow } from '../core/dayList'
import { daySlots, dutyOver } from '../core/dayResult'
import type { Duty } from '../core/db'
import { formatHHMM, toLocalDate } from '../core/time'
import { SLOT_TEXT, SPECIAL_TEXT } from './types'

export interface DayLabel { text: string; tone: 'good' | 'problem' | 'plain' }

/** '8:00 AM to 12:00 PM, 1:00 PM to 5:00 PM'. A line can break only between the two blocks. */
export function dutyText(duty: Duty | null): string {
  return duty ? duty.map((b) => `${formatHHMM(b.start)} to ${formatHHMM(b.end)}`.replace(/ /g, '\u00a0')).join(', ') : 'No duty'
}

function noScans(status: 'notYet' | 'absent', duty: Duty, date: string, now: Date): DayLabel {
  if (status === 'absent') return { text: 'Absent', tone: 'problem' }
  if (date > toLocalDate(now)) return { text: 'Scheduled', tone: 'plain' }
  // only the registration day stays 'notYet' once its duty is over
  return { text: dutyOver(duty, date, now) ? 'Added this day' : 'Not in yet', tone: 'plain' }
}

/** What the attendance list says about one person's day. `now` is the time the row was read. */
export function dayLabels({ day, entries, result, special, waiting, clockBack }: DayRow, date: string, now: Date): DayLabel[] {
  const { status, lateMin, earlyMin, missing, offSchedule } = result
  const labels: DayLabel[] = []
  if (special) labels.push({ text: SPECIAL_TEXT[special.kind], tone: 'plain' })
  if (day.duty && (status === 'notYet' || status === 'absent')) labels.push(noScans(status, day.duty, date, now))
  if (lateMin > 0) labels.push({ text: `Late ${lateMin} min`, tone: 'problem' })
  if (earlyMin > 0) labels.push({ text: `Left early ${earlyMin} min`, tone: 'problem' })
  if (missing.length > 0) labels.push({ text: `Missing: ${missing.map((s) => SLOT_TEXT[s]).join(', ')}`, tone: 'problem' })
  // a scan made before the duty was changed can sit under a time this duty does not use;
  // once the duty is over, a time that nothing filled is listed as missing above
  const slots = daySlots(day.duty)
  const inDuty = (day.duty && dutyOver(day.duty, date, now)) || entries.some((e) => slots.includes(e.slot))
  if (day.duty && status === 'present' && inDuty && labels.length === 0) labels.push({ text: 'On time', tone: 'good' })
  if (offSchedule) labels.push({ text: 'Not on regular schedule', tone: 'plain' })
  if (clockBack) labels.push({ text: 'Clock went back', tone: 'problem' })
  if (waiting > 0) labels.push({ text: 'Correction waiting for approval', tone: 'plain' })
  return labels
}
