import { actorName, requireRole } from './actor'
import { appendEntry } from './chain'
import { SLOTS, type AppDb, type CorrectionRow, type DecisionRow, type LogEntry, type Person, type Slot } from './db'
import { requireReason } from './people'
import { requireDate } from './schedule'
import { toLocalDate } from './time'

export interface EffectiveEntry extends LogEntry { correction: 'none' | 'waiting' | 'approved' }

/**
 * The times that count. A correction counts at once; a rejected one stops counting and what was there before
 * returns. One entry per date and time: if two would count, the one written last wins.
 */
export function effectiveEntries(entries: LogEntry[], corrections: CorrectionRow[], decisions: DecisionRow[]): EffectiveEntry[] {
  const decided = new Map(decisions.map((d) => [d.correctionId, d.approved]))
  const hidden = new Set<string>()
  const status = new Map<string, EffectiveEntry['correction']>()
  for (const c of corrections) {
    const approved = decided.get(c.id)
    if (approved === false) {
      if (c.entryId) hidden.add(c.entryId)
      continue
    }
    if (c.targetId) hidden.add(c.targetId)
    if (c.entryId) status.set(c.entryId, approved ? 'approved' : 'waiting')
  }
  const bySlot = new Map<string, EffectiveEntry>()
  for (const e of [...entries].sort((a, b) => a.seq - b.seq)) {
    if (hidden.has(e.id)) continue
    bySlot.set(`${e.personId} ${e.localDate} ${e.slot}`, { ...e, correction: status.get(e.id) ?? 'none' })
  }
  return [...bySlot.values()].sort((a, b) => a.seq - b.seq)
}

/** Reads this person's corrections. Awaits only Dexie, so it can run inside a transaction over both tables. */
export async function effectiveFor(db: AppDb, personId: string, entries: LogEntry[]): Promise<EffectiveEntry[]> {
  const corrections = await db.corrections.where('personId').equals(personId).sortBy('seq')
  const decisions = corrections.length
    ? await db.decisions.where('correctionId').anyOf(corrections.map((c) => c.id)).toArray()
    : []
  return effectiveEntries(entries, corrections, decisions)
}

export interface CorrectionInput {
  kind: CorrectionRow['kind']
  personId: string
  date: string
  slot: Slot
  time?: string // 'HH:MM', for add and replace
  targetId?: string // for replace and remove
  reason: string
}

/** A mistake the officer can fix; the message is shown on screen. */
export class CorrectionProblem extends Error {}

const SLOT_WORDS: Record<Slot, string> = { am_in: 'AM arrival', am_out: 'AM departure', pm_in: 'PM arrival', pm_out: 'PM departure' }

async function check(db: AppDb, input: CorrectionInput, now: Date): Promise<Date | null> {
  const person = await db.people.get(input.personId)
  if (!person) throw new CorrectionProblem('That person was not found.')
  if (input.date > toLocalDate(now)) throw new CorrectionProblem('This day has not come yet.')
  if (input.date < toLocalDate(new Date(person.createdAtUtc))) throw new CorrectionProblem('This is before the person was added.')
  const entries = await db.log.where('[personId+localDate]').equals([input.personId, input.date]).toArray()
  const current = await effectiveFor(db, input.personId, entries)
  if (input.kind === 'add') {
    if (current.some((e) => e.slot === input.slot)) throw new CorrectionProblem('That time is already filled. Change it instead.')
  } else if (!current.some((e) => e.id === input.targetId && e.slot === input.slot)) {
    throw new CorrectionProblem('That time has changed. Close this and try again.')
  }
  if (input.kind === 'remove') return null

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time ?? '')) throw new CorrectionProblem('Enter the time.')
  const at = new Date(`${input.date}T${input.time}:00+08:00`)
  if (at > now) throw new CorrectionProblem('This time has not come yet.')
  const position = SLOTS.indexOf(input.slot)
  for (const e of current) {
    if (e.id === input.targetId) continue
    const other = SLOTS.indexOf(e.slot)
    const time = new Date(e.atUtc)
    if (other < position && time >= at) throw new CorrectionProblem(`This must be after the ${SLOT_WORDS[e.slot]}.`)
    if (other > position && time <= at) throw new CorrectionProblem(`This must be before the ${SLOT_WORDS[e.slot]}.`)
  }
  return at
}

/** Adds, replaces or removes one time, with a reason. Nothing already saved is changed. */
export async function correct(db: AppDb, input: CorrectionInput, now: Date): Promise<void> {
  const by = requireRole('officer')
  const reason = requireReason(input.reason)
  requireDate(input.date)
  const atUtc = now.toISOString()
  const row: CorrectionRow = {
    id: crypto.randomUUID(), kind: input.kind, personId: input.personId, date: input.date, slot: input.slot,
    entryId: null, targetId: input.kind === 'add' ? null : (input.targetId ?? null),
    reason, byId: by.id, byName: by.name, atUtc,
  }
  const audit = () =>
    db.audit.add({ atUtc, actor: actorName(), action: 'time_corrected', personId: input.personId, reason: `${input.kind} ${SLOT_WORDS[input.slot]}, ${input.date}: ${reason}` })

  if (input.kind === 'remove') {
    await db.transaction('rw', [db.people, db.log, db.corrections, db.decisions, db.audit], async () => {
      await check(db, input, now)
      await db.corrections.add(row)
      await audit()
    })
    return
  }
  await appendEntry(
    db,
    async () => {
      const at = await check(db, input, now)
      return { personId: input.personId, type: 'manual', slot: input.slot, at: at!, replaces: row.targetId }
    },
    {
      tables: [db.corrections, db.audit],
      write: async (entry) => {
        await db.corrections.add({ ...row, entryId: entry.id })
        await audit()
      },
    },
  )
}

/** The approver accepts or rejects a correction. A decision is final; a rejection needs a reason. */
export async function decideCorrection(db: AppDb, correctionId: string, approved: boolean, reason: string, now: Date): Promise<void> {
  const by = requireRole('approver')
  const why = approved ? reason.trim() : requireReason(reason)
  const atUtc = now.toISOString()
  await db.transaction('rw', db.corrections, db.decisions, db.audit, async () => {
    const correction = await db.corrections.where('id').equals(correctionId).first()
    if (!correction) throw new Error('unknown correction')
    if (await db.decisions.where('correctionId').equals(correctionId).count()) throw new Error('already decided')
    await db.decisions.add({ correctionId, approved, reason: why, byId: by.id, byName: by.name, atUtc })
    await db.audit.add({
      atUtc, actor: actorName(), action: 'correction_decided', personId: correction.personId,
      reason: `${approved ? 'approved' : 'rejected'} ${correction.date}${why ? `: ${why}` : ''}`,
    })
  })
}

export interface Pending { correction: CorrectionRow; person: Person; oldAtUtc: string | null; newAtUtc: string | null }

/** Corrections waiting for the approver, oldest first. */
export async function listPending(db: AppDb): Promise<Pending[]> {
  return db.transaction('r', db.corrections, db.decisions, db.people, db.log, async () => {
    const decided = new Set((await db.decisions.toArray()).map((d) => d.correctionId))
    const waiting = (await db.corrections.orderBy('seq').toArray()).filter((c) => !decided.has(c.id))
    const timeOf = async (id: string | null) => (id ? ((await db.log.where('id').equals(id).first())?.atUtc ?? null) : null)
    const rows: Pending[] = []
    for (const correction of waiting) {
      const person = await db.people.get(correction.personId)
      if (person) rows.push({ correction, person, oldAtUtc: await timeOf(correction.targetId), newAtUtc: await timeOf(correction.entryId) })
    }
    return rows
  })
}
