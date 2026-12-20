import { dayResult, type DayResult } from './dayResult'
import type { AppDb, LogEntry, NoteRow, Person } from './db'
import { byName } from './people'
import { dutyOn, type DayDuty } from './schedule'
import { toLocalDate } from './time'

export interface DayRow { person: Person; day: DayDuty; entries: LogEntry[]; result: DayResult; note: string }

/** Everyone's attendance on one date, sorted like listPeople. People registered after that date are left out. */
export async function listDay(db: AppDb, date: string, now: Date): Promise<DayRow[]> {
  return db.transaction('r', [db.people, db.log, db.schedules, db.dutyChanges, db.notes], async () => {
    const registeredOn = (p: Person) => toLocalDate(new Date(p.createdAtUtc))
    const people = (await db.people.toArray()).filter((p) => registeredOn(p) <= date).sort(byName)
    const newest = new Map<string, NoteRow>()
    for (const n of await db.notes.where('date').equals(date).toArray()) {
      if ((n.seq ?? 0) > (newest.get(n.personId)?.seq ?? 0)) newest.set(n.personId, n)
    }
    return Promise.all(
      people.map(async (person): Promise<DayRow> => {
        const day = await dutyOn(db, person.id, date)
        const entries = await db.log.where('[personId+localDate]').equals([person.id, date]).sortBy('seq')
        const result = dayResult({ day, entries, date, registeredOn: registeredOn(person), now })
        return { person, day, entries, result, note: newest.get(person.id)?.text ?? '' }
      }),
    )
  })
}
