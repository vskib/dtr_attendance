import { actorName, requireRole } from './actor'
import { sha256Hex } from './chain'
import type { AppDb } from './db'
import { monthDtr, type Dtr } from './dtr'
import { toLocalDate } from './time'

export type DtrStatus =
  | { kind: 'approved'; byName: string; atUtc: string }
  | { kind: 'changed' } // approved, but something on the form is different now
  | { kind: 'waiting'; count: number } // corrections for this month still to decide
  | { kind: 'none' }

/** Everything printed on the form, in a fixed order. */
export function dtrHash(d: Dtr): Promise<string> {
  return sha256Hex(JSON.stringify([
    d.person.id, d.person.name, d.month, d.hours,
    d.rows.map((r) => [r.day, r.times.am_in ?? '', r.times.am_out ?? '', r.times.pm_in ?? '', r.times.pm_out ?? '', r.word, r.undertimeMin, r.missingScan, r.offSchedule]),
    d.totalUndertimeMin,
  ]))
}

async function waitingCount(db: AppDb, personId: string, month: string): Promise<number> {
  const corrections = await db.corrections.where('personId').equals(personId).filter((c) => c.date.startsWith(month)).toArray()
  if (corrections.length === 0) return 0
  return corrections.length - (await db.decisions.where('correctionId').anyOf(corrections.map((c) => c.id)).count())
}

export async function dtrStatus(db: AppDb, dtr: Dtr): Promise<DtrStatus> {
  const count = await waitingCount(db, dtr.person.id, dtr.month)
  if (count > 0) return { kind: 'waiting', count }
  const rows = await db.dtrApprovals.where('[personId+month]').equals([dtr.person.id, dtr.month]).sortBy('seq')
  const last = rows[rows.length - 1]
  if (!last) return { kind: 'none' }
  return last.hash === (await dtrHash(dtr)) ? { kind: 'approved', byName: last.byName, atUtc: last.atUtc } : { kind: 'changed' }
}

/** A message for the approver, or null when this month was approved. */
export async function approveDtr(db: AppDb, personId: string, month: string, now: Date): Promise<string | null> {
  const by = requireRole('approver')
  if (month >= toLocalDate(now).slice(0, 7)) return 'This month is not over yet.'
  if ((await waitingCount(db, personId, month)) > 0) return 'Decide the waiting corrections first.'
  const hash = await dtrHash(await monthDtr(db, personId, month, now))
  const atUtc = now.toISOString()
  await db.transaction('rw', db.dtrApprovals, db.audit, async () => {
    await db.dtrApprovals.add({ personId, month, hash, byId: by.id, byName: by.name, atUtc })
    await db.audit.add({ atUtc, actor: actorName(), action: 'dtr_approved', personId, reason: month })
  })
  return null
}
