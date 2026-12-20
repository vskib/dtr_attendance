import { appendEntry, sha256Hex } from './chain'
import { SLOTS, type AppDb, type Person, type Slot } from './db'
import { changePin, checkPin, isValidPin } from './pin'
import { toLocalDate } from './time'

export type Refusal =
  | { kind: 'unknownCard' } | { kind: 'revokedCard' }
  | { kind: 'locked'; person: Person } | { kind: 'tooSoon'; person: Person } | { kind: 'dayFull'; person: Person }

export type ClockResult = Refusal
  | { kind: 'wrongPin'; attemptsLeft: number }
  | { kind: 'mustChangePin' } | { kind: 'badNewPin' }
  | { kind: 'recorded'; person: Person; slot: Slot; atUtc: string }

const TOO_SOON_MS = 60_000

/** Checks the person's log at `at`. A negative gap (clock set back) is not "too soon". */
async function nextSlot(db: AppDb, person: Person, at: Date): Promise<Refusal | { kind: 'free'; slot: Slot }> {
  const last = await db.log.where('personId').equals(person.id).last() // highest seq
  if (last) {
    const gap = at.getTime() - new Date(last.atUtc).getTime()
    if (gap >= 0 && gap < TOO_SOON_MS) return { kind: 'tooSoon', person }
  }
  const today = await db.log.where('[personId+localDate]').equals([person.id, toLocalDate(at)]).toArray()
  const used = new Set(today.map((e) => e.slot))
  const slot = SLOTS.find((s) => !used.has(s))
  return slot ? { kind: 'free', slot } : { kind: 'dayFull', person }
}

type Identified = Refusal | { kind: 'askPin'; person: Person; cardId: string }

async function identify(db: AppDb, token: string, now: Date): Promise<Identified> {
  const tokenHash = await sha256Hex(token)
  return db.transaction('r', db.cards, db.people, db.credentials, db.log, async (): Promise<Identified> => {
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
    return { personId: person.id, type: 'scan', slot: next.slot, at, replaces: null }
  })
  if (!entry) {
    if (!refusal) throw new Error('nothing was saved and no reason was given')
    return refusal
  }
  return { kind: 'recorded', person, slot: entry.slot, atUtc: entry.atUtc }
}
