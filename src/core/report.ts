import { listDay, type DayRow } from './dayList'
import { daySlots, dutyOver, toMinutes } from './dayResult'
import type { AppDb, Person, Slot, SpecialKind } from './db'
import { monthDtr } from './dtr'
import { addDays, formatLocalTime, localMinutes, toLocalDate } from './time'

export const LEAVE_KINDS: SpecialKind[] = ['vacation', 'sick', 'emergency', 'leave']

export interface Totals {
  person: Person
  daysPresent: number
  workedMin: number
  lateDays: number
  lateMin: number
  earlyMin: number
  undertimeMin: number // as on the DTR
  absences: number
  overtimeMin: number // shown on its own: it is not taken off undertime
  leave: Partial<Record<SpecialKind, number>>
  officialDays: number
  holidaysWorked: number
}

const minutesAt = (row: DayRow, slot: Slot) => {
  const e = row.entries.find((x) => x.slot === slot)
  return e ? localMinutes(new Date(e.atUtc)) : null
}

/** Time between each arrival and its departure. A scan with no partner counts for nothing. */
function workedMinutes(row: DayRow): number {
  const span = (a: Slot, b: Slot) => {
    const from = minutesAt(row, a)
    const to = minutesAt(row, b)
    return from === null || to === null ? 0 : Math.max(0, to - from)
  }
  if (minutesAt(row, 'am_out') === null && minutesAt(row, 'pm_in') === null) return span('am_in', 'pm_out')
  return span('am_in', 'am_out') + span('pm_in', 'pm_out')
}

/** After the duty ends; or all the time worked on a day off or a holiday. */
function overtimeMinutes(row: DayRow): number {
  if (!row.day.duty || row.special?.kind === 'holiday') return workedMinutes(row)
  if (row.special) return 0
  const out = minutesAt(row, 'pm_out') ?? minutesAt(row, 'am_out')
  return out === null ? 0 : Math.max(0, out - toMinutes(row.day.duty[row.day.duty.length - 1].end))
}

/** Everyone's totals for a month, up to today. */
export async function monthTotals(db: AppDb, month: string, now: Date): Promise<Totals[]> {
  const today = toLocalDate(now)
  const totals = new Map<string, Totals>()
  for (let date = `${month}-01`; date.startsWith(month) && date <= today; date = addDays(date, 1)) {
    for (const row of await listDay(db, date, now)) {
      let t = totals.get(row.person.id)
      if (!t) {
        t = { person: row.person, daysPresent: 0, workedMin: 0, lateDays: 0, lateMin: 0, earlyMin: 0, undertimeMin: 0, absences: 0, overtimeMin: 0, leave: {}, officialDays: 0, holidaysWorked: 0 }
        totals.set(row.person.id, t)
      }
      const { day: { duty }, special, result, entries } = row
      if (entries.length > 0) t.daysPresent++
      t.workedMin += workedMinutes(row)
      t.overtimeMin += overtimeMinutes(row)
      if (result.status === 'absent') t.absences++
      if (duty && !special && dutyOver(duty, date, now)) {
        if (result.lateMin > 0) t.lateDays++
        t.lateMin += result.lateMin
        t.earlyMin += result.earlyMin
      }
      if (special && duty && LEAVE_KINDS.includes(special.kind)) t.leave[special.kind] = (t.leave[special.kind] ?? 0) + 1
      if (special?.kind === 'field' && duty) t.officialDays++
      if (special?.kind === 'holiday' && entries.length > 0) t.holidaysWorked++
    }
  }
  for (const t of totals.values()) t.undertimeMin = (await monthDtr(db, t.person.id, month, now)).totalUndertimeMin
  return [...totals.values()].sort((a, b) => a.person.name.localeCompare(b.person.name))
}

export interface RegisterRow { person: Person; cells: string[] } // A.M. in, A.M. out, P.M. in, P.M. out

const SLOT_ORDER: Slot[] = ['am_in', 'am_out', 'pm_in', 'pm_out']

/** One day of the logbook. "No scan" marks a time that was expected and is not there. */
export async function registerDay(db: AppDb, date: string, now: Date, special: Record<SpecialKind, string>): Promise<RegisterRow[]> {
  return (await listDay(db, date, now)).map((row) => {
    const expected = row.day.duty && !row.special && dutyOver(row.day.duty, date, now) && row.result.status !== 'notYet' ? daySlots(row.day.duty) : []
    const cells = SLOT_ORDER.map((slot) => {
      const e = row.entries.find((x) => x.slot === slot)
      if (e) return formatLocalTime(new Date(e.atUtc))
      return expected.includes(slot) ? 'No scan' : ''
    })
    if (row.entries.length === 0 && row.special) cells[0] = special[row.special.kind]
    else if (row.entries.length === 0 && !row.day.duty) cells[0] = 'Off'
    return { person: row.person, cells }
  })
}

/** Text for a spreadsheet: every cell quoted, and none that a spreadsheet would run as a formula. */
export function toCsv(rows: (string | number)[][]): string {
  const cell = (value: string | number) => {
    const text = String(value)
    return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`
  }
  return `\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`
}
