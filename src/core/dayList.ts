import { dayResult, type DayResult } from './dayResult'
import type { AppDb, LogEntry, NoteRow, Person } from './db'
import { byName } from './people'
import { dutyOn, type DayDuty } from './schedule'
import { newestSpecials, specialFor, type Special } from './specialDays'
import { toLocalDate } from './time'

export interface DayRow { person: Person; day: DayDuty; entries: LogEntry[]; result: DayResult; note: string; special: Special | null }

/** Everyone's attendance on one date, sorted like listPeople. People registered after that date are left out. */
export async function listDay(db: AppDb, date: string, now: Date): Promise<DayRow[]> {
  return db.transaction('r', [db.people, db.log, db.schedules, db.dutyChanges, db.notes, db.specialDays], async () => {
    const registeredOn = (p: Person) => toLocalDate(new Date(p.createdAtUtc))
    const people = (await db.people.toArray()).filter((p) => registeredOn(p) <= date).sort(byName)
    const newest = new Map<string, NoteRow>()
    for (const n of await db.notes.where('date').equals(date).toArray()) {
      if ((n.seq ?? 0) > (newest.get(n.personId)?.seq ?? 0)) newest.set(n.personId, n)
    }
    const specials = newestSpecials(await db.specialDays.where('date').equals(date).toArray())
    return Promise.all(
      people.map(async (person): Promise<DayRow> => {
        const day = await dutyOn(db, person.id, date)
        const entries = await db.log.where('[personId+localDate]').equals([person.id, date]).sortBy('seq')
        const special = specialFor(specials, person.id, date)
        const result = dayResult({ day, special: special?.kind ?? null, entries, date, registeredOn: registeredOn(person), now })
        return { person, day, entries, result, note: newest.get(person.id)?.text ?? '', special }
      }),
    )
  })
}
