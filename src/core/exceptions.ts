import { listPending } from './corrections'
import { listDay } from './dayList'
import type { AppDb, Slot } from './db'
import { monthDtr } from './dtr'
import { dtrStatus } from './dtrApproval'
import { addDays, toLocalDate } from './time'

export type ExceptionKind = 'missing' | 'absent' | 'clock' | 'double' | 'waiting' | 'rejected' | 'changed'
export interface Exception { kind: ExceptionKind; date: string; person: string; slots: Slot[]; text: string }

export const DAYS_BACK = 31

/** Everything an officer should look at, newest first. A refused second scan is never saved, so it cannot appear. */
export async function listExceptions(db: AppDb, now: Date): Promise<Exception[]> {
  const out: Exception[] = []
  const today = toLocalDate(now)
  for (let back = 0; back < DAYS_BACK; back++) {
    const date = addDays(today, -back)
    for (const { person, entries, result, clockBack } of await listDay(db, date, now)) {
      const add = (kind: ExceptionKind, slots: Slot[] = [], text = '') => out.push({ kind, date, person: person.name, slots, text })
      if (result.status === 'absent') add('absent')
      else if (entries.length > 0 && result.missing.length > 0) add('missing', result.missing)
      if (clockBack) add('clock')
      const slots = entries.map((e) => e.slot)
      const twice = slots.filter((s, i) => slots.indexOf(s) !== i)
      if (twice.length > 0) add('double', [...new Set(twice)])
    }
  }

  for (const { correction, person } of await listPending(db)) {
    out.push({ kind: 'waiting', date: correction.date, person: person.name, slots: [correction.slot], text: correction.reason })
  }

  const rejected = (await db.decisions.toArray()).filter((d) => !d.approved)
  for (const decision of rejected) {
    const correction = await db.corrections.where('id').equals(decision.correctionId).first()
    if (!correction || correction.date < addDays(today, -DAYS_BACK)) continue
    const person = await db.people.get(correction.personId)
    out.push({ kind: 'rejected', date: correction.date, person: person?.name ?? 'Unknown', slots: [correction.slot], text: decision.reason })
  }

  const approved = new Set((await db.dtrApprovals.toArray()).map((a) => `${a.month} ${a.personId}`))
  for (const key of approved) {
    const [month, personId] = key.split(' ')
    const dtr = await monthDtr(db, personId, month, now)
    if ((await dtrStatus(db, dtr)).kind === 'changed') out.push({ kind: 'changed', date: `${month}-01`, person: dtr.person.name, slots: [], text: month })
  }

  return out.sort((a, b) => b.date.localeCompare(a.date) || a.person.localeCompare(b.person))
}
