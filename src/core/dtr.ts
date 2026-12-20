import { effectiveFor } from './corrections'
import { dayResult, dutyOver, toMinutes } from './dayResult'
import type { AppDb, Duty, LogEntry, Person, ScheduleRow, Slot, SpecialKind } from './db'
import { dutyFrom, sameWeek, weekFrom } from './schedule'
import { EVERYONE, newestSpecials, specialFor } from './specialDays'
import { formatHHMM, formatLocalTime, toLocalDate, weekday } from './time'

export interface DtrRow {
  day: number
  times: Partial<Record<Slot, string>> // '8:03', with 'M' after a manual one
  word: string
  undertimeMin: number
  missingScan: boolean
  offSchedule: boolean
}
export interface Dtr { person: Person; month: string; hours: string; rows: DtrRow[]; totalUndertimeMin: number }

const WORDS: Record<SpecialKind, string> = { holiday: 'Holiday', vacation: 'Vacation leave', sick: 'Sick leave', emergency: 'Emergency leave', leave: 'Leave', field: 'Official business' }

/** The columns already say A.M. and P.M., so the half of the day is added only where it differs. */
function timeText(e: LogEntry): string {
  const [clock, half] = formatLocalTime(new Date(e.atUtc)).split(' ')
  const noonOut = e.slot === 'am_out' && clock.startsWith('12:') // noon to 12:59 PM
  const text = noonOut || half === (e.slot.startsWith('am') ? 'AM' : 'PM') ? clock : `${clock} ${half}`
  return e.type === 'manual' ? `${text} M` : text
}

function offWord(date: string): string {
  return { 0: 'Sunday', 6: 'Saturday' }[weekday(date)] ?? 'Off'
}

const length = (duty: Duty, n: number) => toMinutes(duty[n].end) - toMinutes(duty[n].start)

function hoursText(schedules: ScheduleRow[], dates: string[]): string {
  const weeks = dates.map((d) => weekFrom(schedules, d))
  const texts = new Set(
    weeks[0].flatMap((duty) => (duty ? [duty.map((b) => `${formatHHMM(b.start)}-${formatHHMM(b.end)}`).join(', ')] : [])),
  )
  return texts.size === 1 && weeks.every((w) => sameWeek(w, weeks[0])) ? [...texts][0] : 'As scheduled'
}

/** One person's month, computed from the log, the duty in force on each date, and the special days. */
export async function monthDtr(db: AppDb, personId: string, month: string, now: Date): Promise<Dtr> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('not a valid month')
  const [year, monthNumber] = month.split('-').map(Number)
  const count = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const dates = Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  const last = dates[count - 1]

  return db.transaction('r', [db.people, db.log, db.schedules, db.dutyChanges, db.specialDays, db.corrections, db.decisions], async () => {
    const person = await db.people.get(personId)
    if (!person) throw new Error('unknown person')
    const schedules = await db.schedules.where('personId').equals(personId).toArray()
    const changes = await db.dutyChanges.where('personId').equals(personId).toArray()
    const specials = newestSpecials(
      await db.specialDays.where('date').between(dates[0], last, true, true)
        .filter((r) => r.personId === personId || r.personId === EVERYONE).toArray(),
    )
    const logged = await db.log.where('[personId+localDate]').between([personId, dates[0]], [personId, last], true, true).sortBy('seq')
    const log = await effectiveFor(db, personId, logged)
    const registeredOn = toLocalDate(new Date(person.createdAtUtc))
    const today = toLocalDate(now)
    const removedOn = person.removedAtUtc ? toLocalDate(new Date(person.removedAtUtc)) : null

    const rows = dates.map((date, i): DtrRow => {
      const row: DtrRow = { day: i + 1, times: {}, word: '', undertimeMin: 0, missingScan: false, offSchedule: false }
      const entries = log.filter((e) => e.localDate === date)
      if (date < registeredOn || date > today || (date === registeredOn && entries.length === 0)) return row
      if (removedOn && (date > removedOn || (date === removedOn && entries.length === 0))) return row

      const day = dutyFrom(schedules, changes, date)
      const special = specialFor(specials, personId, date)?.kind ?? null
      const result = dayResult({ day, special, entries, date, registeredOn, now })
      for (const e of entries) row.times[e.slot] = timeText(e)
      if (special) row.word = WORDS[special]
      else if (result.status === 'absent') row.word = 'Absent'
      else if (result.status === 'off') row.word = offWord(date)
      if (entries.length === 0) return row

      const { duty } = day
      // until today's duty is over, its times are shown with nothing counted or marked
      if (duty && !special && !dutyOver(duty, date, now)) return row
      row.offSchedule = result.offSchedule
      if (!duty || special) return row

      let undertime = result.lateMin + result.earlyMin
      if (duty.length === 1) {
        row.missingScan = result.missing.length > 0
      } else {
        const blocks: Slot[][] = [['am_in', 'am_out'], ['pm_in', 'pm_out']]
        blocks.forEach((slots, n) => {
          const missing = slots.filter((s) => result.missing.includes(s)).length
          if (result.dayEnded && n === 1) { row.missingScan = true; return } // the departure ended the day
          if (missing === 1) row.missingScan = true
          // a half-day absence; like a whole one, never on the day the person was registered
          if (missing === 2 && date > registeredOn) undertime += length(duty, n)
        })
      }
      row.undertimeMin = Math.min(undertime, duty.reduce((sum, _, n) => sum + length(duty, n), 0))
      return row
    })

    const employed = dates.filter((d) => d >= registeredOn)
    return {
      person,
      month,
      hours: hoursText(schedules, employed.length > 0 ? employed : [last]),
      rows,
      totalUndertimeMin: rows.reduce((sum, r) => sum + r.undertimeMin, 0),
    }
  })
}
