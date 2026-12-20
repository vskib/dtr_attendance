import type { AppDb, SpecialDayRow, SpecialKind } from './db'
import { actorName } from './actor'
import { requireReason } from './people'
import { requireDate, uniqueIds } from './schedule'
import { addDays } from './time'

export const EVERYONE = '*'
const MAX_DAYS = 366
const AUDIT_TEXT: Record<SpecialKind, string> = { holiday: 'Holiday', vacation: 'Vacation leave', sick: 'Sick leave', emergency: 'Emergency leave', leave: 'Leave', field: 'Official business' }

export interface Special { kind: SpecialKind; reason: string }

/** Marks each date of the range, or clears it with kind null: for all of them, or none if anything fails. */
export async function setSpecialDays(
  db: AppDb,
  who: string[] | 'everyone',
  from: string,
  to: string,
  kind: SpecialKind | null,
  reason: string,
  now: Date,
): Promise<void> {
  requireDate(from)
  requireDate(to)
  if (to < from) throw new Error('the last date is before the first')
  if (to > addDays(from, MAX_DAYS - 1)) throw new Error('at most 366 days at a time')
  if (kind === 'holiday' && who !== 'everyone') throw new Error('a holiday is for everyone')
  if (kind && kind !== 'holiday' && who === 'everyone') throw new Error('choose the people')
  const why = requireReason(reason)
  const ids = who === 'everyone' ? [EVERYONE] : uniqueIds(who)
  const atUtc = now.toISOString()
  const dates: string[] = []
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date)
  const summary = `${kind ? AUDIT_TEXT[kind] : 'Cleared'}, ${from === to ? from : `${from} to ${to}`}: ${why}`
  await db.transaction('rw', db.people, db.specialDays, db.audit, async () => {
    for (const personId of ids) {
      if (who !== 'everyone' && !(await db.people.get(personId))) throw new Error('unknown person')
      await db.specialDays.bulkAdd(dates.map((date) => ({ date, personId, kind, reason: why, atUtc })))
      await db.audit.add({ atUtc, actor: actorName(), action: 'special_day_set', personId, reason: summary })
    }
  })
}

const keyOf = (personId: string, date: string) => `${date} ${personId}`

/** The row that counts for each date and person (or everyone): the one saved last. */
export function newestSpecials(rows: SpecialDayRow[]): Map<string, SpecialDayRow> {
  const newest = new Map<string, SpecialDayRow>()
  for (const r of rows) {
    const key = keyOf(r.personId, r.date)
    if ((r.seq ?? 0) > (newest.get(key)?.seq ?? 0)) newest.set(key, r)
  }
  return newest
}

/** A person's own special day wins over a holiday. */
export function specialFor(newest: Map<string, SpecialDayRow>, personId: string, date: string): Special | null {
  for (const id of [personId, EVERYONE]) {
    const row = newest.get(keyOf(id, date))
    if (row?.kind) return { kind: row.kind, reason: row.reason }
  }
  return null
}

export async function specialOn(db: AppDb, personId: string, date: string): Promise<Special | null> {
  return specialFor(newestSpecials(await db.specialDays.where('date').equals(date).toArray()), personId, date)
}

/** What is marked on one date, for everyone (personId '*') and for single people. */
export async function specialsOn(db: AppDb, date: string): Promise<(Special & { personId: string })[]> {
  const newest = newestSpecials(await db.specialDays.where('date').equals(date).toArray())
  return [...newest.values()].flatMap(({ personId, kind, reason }) => (kind ? [{ personId, kind, reason }] : []))
}
