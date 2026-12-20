import { appendEntry, sha256Hex } from './chain'
import { effectiveFor } from './corrections'
import { NOON, daySlots, toMinutes } from './dayResult'
import { SLOTS, type AppDb, type Duty, type Person, type Slot } from './db'
import { changePin, checkPin, isValidPin } from './pin'
import { dutyOn } from './schedule'
import { localMinutes, toLocalDate } from './time'

export type Refusal =
  | { kind: 'unknownCard' } | { kind: 'revokedCard' }
  | { kind: 'locked'; person: Person } | { kind: 'tooSoon'; person: Person } | { kind: 'dayFull'; person: Person }

export type ClockResult = Refusal
  | { kind: 'wrongPin'; attemptsLeft: number }
  | { kind: 'mustChangePin' } | { kind: 'badNewPin' }
  | { kind: 'recorded'; person: Person; slot: Slot; atUtc: string; onSchedule: boolean } // onSchedule: that date has duty, regular or assigned

const TOO_SOON_MS = 60_000

/** From this minute on, a person who already scanned is leaving: the last hour of duty, or its second half if shorter. */
function leavingFrom(duty: Duty): number {
  const last = duty[duty.length - 1]
  const end = toMinutes(last.end)
  return Math.max(end - 60, (toMinutes(last.start) + end) / 2)
}

/**
 * The time the next scan fills: the first of the day's times after every used one,
 * or the final departure near the end of duty. null = day full.
 */
export function chooseSlot(duty: Duty | null, used: ReadonlySet<Slot>, minutes: number): Slot | null {
  const order = daySlots(duty)
  if (used.size === 0) {
    const afternoonFrom = !duty ? NOON : duty.length === 2 ? toMinutes(duty[0].end) : Infinity
    return minutes >= afternoonFrom ? 'pm_in' : order[0]
  }
  const latest = Math.max(...[...used].map((s) => SLOTS.indexOf(s)))
  const isLater = (s: Slot) => SLOTS.indexOf(s) > latest
  const departure = order[order.length - 1]
  if (duty && isLater(departure) && minutes >= leavingFrom(duty)) return departure
  const next = order.find(isLater)
  if (next) return next
  // The schedule changed after the latest scan and its order has nothing left. A schedule never refuses a scan.
  return order.includes(SLOTS[latest]) ? null : SLOTS.find(isLater) ?? null
}

/** Checks the person's log and duty at `at`. A negative gap (clock set back) is not "too soon". */
async function nextSlot(db: AppDb, person: Person, at: Date): Promise<Refusal | { kind: 'free'; slot: Slot; onSchedule: boolean }> {
  const last = await db.log.where('personId').equals(person.id).filter((e) => e.type === 'scan').last() // newest scan
  if (last) {
    const gap = at.getTime() - new Date(last.atUtc).getTime()
    if (gap >= 0 && gap < TOO_SOON_MS) return { kind: 'tooSoon', person }
  }
  const date = toLocalDate(at)
  const today = await effectiveFor(db, person.id, await db.log.where('[personId+localDate]').equals([person.id, date]).toArray())
  const { duty } = await dutyOn(db, person.id, date)
  const slot = chooseSlot(duty, new Set(today.map((e) => e.slot)), localMinutes(at))
  return slot ? { kind: 'free', slot, onSchedule: duty !== null } : { kind: 'dayFull', person }
}

type Identified = Refusal | { kind: 'askPin'; person: Person; cardId: string }

async function identify(db: AppDb, token: string, now: Date): Promise<Identified> {
  const tokenHash = await sha256Hex(token)
  return db.transaction('r', [db.cards, db.people, db.credentials, db.log, db.schedules, db.dutyChanges, db.corrections, db.decisions], async (): Promise<Identified> => {
    const card = await db.cards.where('tokenHash').equals(tokenHash).first()
    if (!card) return { kind: 'unknownCard' }
    if (card.revokedAtUtc !== null) return { kind: 'revokedCard' }
    const person = await db.people.get(card.personId)
    if (!person) return { kind: 'unknownCard' }
    if ((await db.credentials.get(person.id))?.lockedAtUtc) return { kind: 'locked', person }
    const next = await nextSlot(db, person, now)
    return next.kind === 'free' ? { kind: 'askPin', person, cardId: card.id } : next
  })
}

export async function identifyCard(db: AppDb, token: string, now: Date): Promise<Refusal | { kind: 'askPin'; person: Person }> {
  const found = await identify(db, token, now)
  return found.kind === 'askPin' ? { kind: 'askPin', person: found.person } : found
}

/** There is no way to clock in without a card token and a PIN. */
export async function clockIn(
  db: AppDb,
  input: { token: string; pin: string; newPin?: string },
  now: () => Date,
): Promise<ClockResult> {
  const identified = await identify(db, input.token, now())
  if (identified.kind !== 'askPin') return identified
  const { person, cardId } = identified

  let pinResult = await checkPin(db, person.id, input.pin, now())
  if (pinResult.kind === 'wrong') return { kind: 'wrongPin', attemptsLeft: pinResult.attemptsLeft }
  if (pinResult.kind === 'locked') return { kind: 'locked', person }

  if (pinResult.mustChange) {
    const { newPin } = input
    if (newPin === undefined) return { kind: 'mustChangePin' }
    if (!isValidPin(newPin) || newPin === input.pin) return { kind: 'badNewPin' }
    const changed = await changePin(db, person.id, newPin, now(), { credentialHash: pinResult.credentialHash, cardId })
    if (changed.kind === 'locked') return { kind: 'locked', person }
    if (changed.kind === 'revokedCard') return { kind: 'revokedCard' }
    if (changed.kind === 'stale') {
      // The credential changed under us: an officer reset, or an identical submission that won the race.
      const cur = await db.credentials.get(person.id)
      if (cur?.lockedAtUtc) return { kind: 'locked', person }
      if (cur?.mustChange) return { kind: 'mustChangePin' } // reset: start over with the new temporary PIN, no attempt counted
      pinResult = await checkPin(db, person.id, newPin, now())
      if (pinResult.kind === 'wrong') return { kind: 'wrongPin', attemptsLeft: pinResult.attemptsLeft }
      if (pinResult.kind === 'locked') return { kind: 'locked', person }
      if (pinResult.mustChange) return { kind: 'mustChangePin' }
    }
  }

  let refusal: Refusal | null = null
  let onSchedule = false
  const entry = await appendEntry(db, async () => {
    const at = now() // one reading for the checks and the saved time
    const [card, credential] = await Promise.all([db.cards.get(cardId), db.credentials.get(person.id)])
    const next = !card || card.revokedAtUtc !== null ? { kind: 'revokedCard' as const }
      : credential?.lockedAtUtc ? { kind: 'locked' as const, person }
      : await nextSlot(db, person, at)
    if (next.kind !== 'free') {
      refusal = next
      return null
    }
    onSchedule = next.onSchedule
    return { personId: person.id, type: 'scan', slot: next.slot, at, replaces: null }
  }, {
    tables: [db.flags],
    write: async (saved) => {
      // earlier than the entry before it: the device clock was set back, so the officer should look
      // compared with scans only: a correction by hand carries a past time on purpose
      const before = await db.log.where(':id').below(saved.seq).and((e) => e.type === 'scan').last()
      if (before && saved.atUtc < before.atUtc) await db.flags.add({ entryId: saved.id, kind: 'clock_back', atUtc: saved.atUtc })
    },
  })
  if (!entry) {
    if (!refusal) throw new Error('nothing was saved and no reason was given')
    return refusal
  }
  return { kind: 'recorded', person, slot: entry.slot, atUtc: entry.atUtc, onSchedule }
}
