import { effectiveFor, type EffectiveEntry } from './corrections'
import { dayResult, type DayResult } from './dayResult'
import type { AppDb, NoteRow, Person } from './db'
import { byName } from './people'
import { dutyOn, type DayDuty } from './schedule'
import { newestSpecials, specialFor, type Special } from './specialDays'
import { toLocalDate } from './time'

export interface DayRow { person: Person; day: DayDuty; entries: EffectiveEntry[]; waiting: number; clockBack: boolean; result: DayResult; note: string; special: Special | null }

/** Everyone's attendance on one date, sorted like listPeople. People registered after that date are left out. */
export async function listDay(db: AppDb, date: string, now: Date): Promise<DayRow[]> {
  return db.transaction('r', [db.people, db.log, db.schedules, db.dutyChanges, db.notes, db.specialDays, db.corrections, db.decisions, db.flags], async () => {
    const registeredOn = (p: Person) => toLocalDate(new Date(p.createdAtUtc))
    const removedOn = (p: Person) => (p.removedAtUtc ? toLocalDate(new Date(p.removedAtUtc)) : null)
    const people = (await db.people.toArray()).filter((p) => registeredOn(p) <= date && date <= (removedOn(p) ?? date)).sort(byName)
    const newest = new Map<string, NoteRow>()
    for (const n of await db.notes.where('date').equals(date).toArray()) {
      if ((n.seq ?? 0) > (newest.get(n.personId)?.seq ?? 0)) newest.set(n.personId, n)
    }
    const specials = newestSpecials(await db.specialDays.where('date').equals(date).toArray())
    const rows = await Promise.all(
      people.map(async (person): Promise<DayRow> => {
        const day = await dutyOn(db, person.id, date)
        const logged = await db.log.where('[personId+localDate]').equals([person.id, date]).sortBy('seq')
        const entries = await effectiveFor(db, person.id, logged)
        const corrections = await db.corrections.where('personId').equals(person.id).filter((c) => c.date === date).toArray()
        const decided = corrections.length ? await db.decisions.where('correctionId').anyOf(corrections.map((c) => c.id)).count() : 0
        const special = specialFor(specials, person.id, date)
        const result = dayResult({ day, special: special?.kind ?? null, entries, date, registeredOn: registeredOn(person), now })
        const clockBack = (await db.flags.where('entryId').anyOf(entries.map((e) => e.id)).count()) > 0
        return { person, day, entries, waiting: corrections.length - decided, clockBack, result, note: newest.get(person.id)?.text ?? '', special }
      }),
    )
    // on the day of removal, a person shows only if they scanned
    return rows.filter((r) => removedOn(r.person) !== date || r.entries.length > 0)
  })
}
