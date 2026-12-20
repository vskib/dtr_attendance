import { sha256Hex } from './chain'
import type { AppDb, Person, PersonType } from './db'
import { makeCredential, randomTempPin } from './pin'

export const UNVERIFIED_OFFICER = 'officer (not signed in)' // audit actor until phase 3

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function requireReason(reason: string): string {
  const trimmed = reason.trim()
  if (!trimmed) throw new Error('a reason is required')
  return trimmed
}

export async function registerPerson(
  db: AppDb,
  input: { name: string; position: string; personType: PersonType },
  now: Date,
): Promise<{ person: Person; token: string; tempPin: string }> {
  const name = input.name.trim()
  const position = input.position.trim()
  if (!name || !position) throw new Error('name and position are required')
  const atUtc = now.toISOString()
  const person: Person = { id: crypto.randomUUID(), name, position, personType: input.personType, createdAtUtc: atUtc }
  const token = newToken()
  const tempPin = randomTempPin()
  const tokenHash = await sha256Hex(token)
  const credential = await makeCredential(person.id, tempPin, true)

  await db.transaction('rw', [db.people, db.cards, db.credentials, db.audit], async () => {
    await db.people.add(person)
    await db.cards.add({ id: crypto.randomUUID(), personId: person.id, tokenHash, issuedAtUtc: atUtc, revokedAtUtc: null })
    await db.credentials.add(credential)
    await db.audit.add({ atUtc, actor: UNVERIFIED_OFFICER, action: 'person_registered', personId: person.id, reason: 'registered' })
  })
  return { person, token, tempPin }
}

/** Gives each person a new card and revokes the old one: all of them, or none if anything fails. */
export async function reissueCards(db: AppDb, personIds: string[], reason: string, now: Date): Promise<{ person: Person; token: string }[]> {
  const why = requireReason(reason)
  const ids = [...new Set(personIds)]
  if (ids.length === 0) throw new Error('no people')
  // hashed before the transaction, which would not stay open while waiting for the hash
  const fresh = await Promise.all(
    ids.map(async (personId) => {
      const token = newToken()
      return { personId, token, tokenHash: await sha256Hex(token) }
    }),
  )
  const atUtc = now.toISOString()
  return db.transaction('rw', db.people, db.cards, db.audit, async () => {
    const issued: { person: Person; token: string }[] = []
    for (const { personId, token, tokenHash } of fresh) {
      const person = await db.people.get(personId)
      if (!person) throw new Error('unknown person')
      await db.cards.where('personId').equals(personId).filter((c) => c.revokedAtUtc === null).modify({ revokedAtUtc: atUtc })
      await db.cards.add({ id: crypto.randomUUID(), personId, tokenHash, issuedAtUtc: atUtc, revokedAtUtc: null })
      await db.audit.add({ atUtc, actor: UNVERIFIED_OFFICER, action: 'card_reissued', personId, reason: why })
      issued.push({ person, token })
    }
    return issued
  })
}

export async function reissueCard(db: AppDb, personId: string, reason: string, now: Date): Promise<{ token: string }> {
  const [{ token }] = await reissueCards(db, [personId], reason, now)
  return { token }
}

export async function resetPin(db: AppDb, personId: string, reason: string, now: Date): Promise<{ tempPin: string }> {
  const why = requireReason(reason)
  const tempPin = randomTempPin()
  const credential = await makeCredential(personId, tempPin, true)
  await db.transaction('rw', db.people, db.credentials, db.audit, async () => {
    if (!(await db.people.get(personId))) throw new Error('unknown person')
    await db.credentials.put(credential)
    await db.audit.add({ atUtc: now.toISOString(), actor: UNVERIFIED_OFFICER, action: 'pin_reset', personId, reason: why })
  })
  return { tempPin }
}

export async function unlock(db: AppDb, personId: string, reason: string, now: Date): Promise<void> {
  const why = requireReason(reason)
  await db.transaction('rw', db.credentials, db.audit, async () => {
    if (!(await db.credentials.get(personId))) throw new Error('unknown person')
    await db.credentials.update(personId, { failedAttempts: 0, lockedAtUtc: null })
    await db.audit.add({ atUtc: now.toISOString(), actor: UNVERIFIED_OFFICER, action: 'unlocked', personId, reason: why })
  })
}

export const byName = (a: Person, b: Person) => a.name.localeCompare(b.name, 'fil', { sensitivity: 'base' })

export async function listPeople(db: AppDb): Promise<{ person: Person; locked: boolean }[]> {
  return db.transaction('r', db.people, db.credentials, async () => {
    const people = (await db.people.toArray()).sort(byName)
    const credentials = await db.credentials.bulkGet(people.map((p) => p.id))
    return people.map((person, i) => ({ person, locked: credentials[i]?.lockedAtUtc != null }))
  })
}
