import type { AppDb, Block, Duty, DutyChangeRow, ScheduleRow, Week } from './db'
import { UNVERIFIED_OFFICER, requireReason } from './people'
import { toLocalDate, weekday } from './time'

const WEEKDAY_DUTY: Duty = [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '17:00' }]
/** Used for anyone with no schedule saved: Monday to Friday. */
export const DEFAULT_WEEK: Week = [null, WEEKDAY_DUTY, WEEKDAY_DUTY, WEEKDAY_DUTY, WEEKDAY_DUTY, WEEKDAY_DUTY, null]

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

function validDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date
}

export function requireDate(date: string): void {
  if (!validDate(date)) throw new Error('not a valid date')
}

/** A message for the form, or null when the duty is fine. */
export function dutyProblem(duty: Duty): string | null {
  const blocks: Block[] = duty
  if (blocks.length < 1 || blocks.length > 2) return 'duty needs one or two blocks of time'
  for (const b of blocks) {
    if (!TIME.test(b.start) || !TIME.test(b.end)) return 'enter each time as hours and minutes, such as 08:00'
  }
  if (blocks[blocks.length - 1].end <= blocks[0].start) return 'each end time must be after its start time'
  // the duty as a whole is fine, so what is wrong is the break between the two blocks
  if (blocks.some((b) => b.end <= b.start) || (blocks.length === 2 && blocks[1].start < blocks[0].end)) {
    return 'the break must end after it starts and fit inside the duty hours'
  }
  return null
}

function requireWeek(week: Week): void {
  if (week.length !== 7) throw new Error('a week needs seven days')
  for (const duty of week) {
    const problem = duty && dutyProblem(duty)
    if (problem) throw new Error(problem)
  }
}

export function uniqueIds(personIds: string[]): string[] {
  const ids = [...new Set(personIds)]
  if (ids.length === 0) throw new Error('no people')
  return ids
}

/** The weekly duty applies from `from` (today or later) for each person: all of them, or none if anything fails. */
export async function setSchedule(db: AppDb, personIds: string[], week: Week, from: string, now: Date): Promise<void> {
  requireDate(from)
  if (from < toLocalDate(now)) throw new Error('the start date cannot be in the past')
  requireWeek(week)
  const ids = uniqueIds(personIds)
  const atUtc = now.toISOString()
  await db.transaction('rw', db.people, db.schedules, db.audit, async () => {
    for (const personId of ids) {
      if (!(await db.people.get(personId))) throw new Error('unknown person')
      await db.schedules.add({ personId, from, week, atUtc })
      await db.audit.add({ atUtc, actor: UNVERIFIED_OFFICER, action: 'schedule_set', personId, reason: `from ${from}` })
    }
  })
}

/** Gives duty, or takes it off with null, on one date. Past dates are allowed. */
export async function changeDuty(
  db: AppDb,
  personIds: string[],
  date: string,
  duty: Duty | null,
  reason: string,
  now: Date,
): Promise<void> {
  requireDate(date)
  const why = requireReason(reason)
  if (duty) {
    const problem = dutyProblem(duty)
    if (problem) throw new Error(problem)
  }
  const ids = uniqueIds(personIds)
  const atUtc = now.toISOString()
  await db.transaction('rw', db.people, db.dutyChanges, db.audit, async () => {
    for (const personId of ids) {
      if (!(await db.people.get(personId))) throw new Error('unknown person')
      await db.dutyChanges.add({ personId, date, duty, reason: why, atUtc })
      await db.audit.add({ atUtc, actor: UNVERIFIED_OFFICER, action: 'duty_changed', personId, reason: why })
    }
  })
}

/** Sets the note for a person's day. Empty text clears it. */
export async function setNote(db: AppDb, personId: string, date: string, text: string, now: Date): Promise<void> {
  requireDate(date)
  const note = text.trim()
  const atUtc = now.toISOString()
  await db.transaction('rw', db.people, db.notes, db.audit, async () => {
    if (!(await db.people.get(personId))) throw new Error('unknown person')
    await db.notes.add({ personId, date, text: note, atUtc })
    await db.audit.add({ atUtc, actor: UNVERIFIED_OFFICER, action: 'note_set', personId, reason: note ? 'note set' : 'note cleared' })
  })
}

export interface DayDuty { duty: Duty | null; regular: boolean; assigned: boolean; reason: string | null }

// The two reads below await only Dexie, so they can run inside a caller's transaction over schedules and dutyChanges.

/** The week with the latest `from` on or before the date; on a tie, the one saved last. */
export async function weekOn(db: AppDb, personId: string, date: string): Promise<Week> {
  return weekFrom(await db.schedules.where('personId').equals(personId).toArray(), date)
}

/** The same, from all the schedules of one person. */
export function weekFrom(schedules: ScheduleRow[], date: string): Week {
  let best: ScheduleRow | undefined
  for (const r of schedules) {
    if (r.from > date) continue
    if (!best || r.from > best.from || (r.from === best.from && (r.seq ?? 0) > (best.seq ?? 0))) best = r
  }
  return best ? best.week : DEFAULT_WEEK
}

export async function dutyOn(db: AppDb, personId: string, date: string): Promise<DayDuty> {
  const schedules = await db.schedules.where('personId').equals(personId).toArray()
  return dutyFrom(schedules, await db.dutyChanges.where('personId').equals(personId).toArray(), date)
}

/** The same, from all the schedules and single-day changes of one person. */
export function dutyFrom(schedules: ScheduleRow[], changes: DutyChangeRow[], date: string): DayDuty {
  const regularDuty = weekFrom(schedules, date)[weekday(date)] ?? null
  let change: DutyChangeRow | undefined
  for (const r of changes) if (r.date === date && (!change || (r.seq ?? 0) > (change.seq ?? 0))) change = r
  if (!change) return { duty: regularDuty, regular: regularDuty !== null, assigned: false, reason: null }
  return { duty: change.duty, regular: regularDuty !== null, assigned: change.duty !== null, reason: change.reason }
}

export interface UpcomingSchedule { personId: string; from: string }

export const sameWeek = (a: Week, b: Week) => {
  const text = (w: Week) => w.map((duty) => (duty ? duty.map((b) => `${b.start}-${b.end}`).join() : 'off')).join(';')
  return text(a) === text(b)
}

/** The dates after the given one on which a different week starts for these people: oldest first, each once per person. */
export async function upcomingSchedules(db: AppDb, personIds: string[], date: string): Promise<UpcomingSchedule[]> {
  requireDate(date)
  const rows = await db.schedules.where('personId').anyOf(personIds).toArray()
  // by start date, and on a tie the one saved last at the end, as it is the one that counts
  rows.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : (a.seq ?? 0) - (b.seq ?? 0)))
  const inForce = new Map<string, Week>()
  const found: UpcomingSchedule[] = []
  rows.forEach((r, i) => {
    if (rows.slice(i + 1).some((s) => s.personId === r.personId && s.from === r.from)) return // replaced
    const before = inForce.get(r.personId) ?? DEFAULT_WEEK
    if (r.from > date && !sameWeek(r.week, before)) found.push({ personId: r.personId, from: r.from })
    inForce.set(r.personId, r.week)
  })
  return found
}
