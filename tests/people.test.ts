import { afterEach, beforeEach, expect, test } from 'vitest'
import { openDb, type AppDb } from '../src/core/db'
import { checkPin } from '../src/core/pin'
import { UNVERIFIED_OFFICER } from '../src/core/actor'
import { listPeople, registerPerson, reissueCard, reissueCards, resetPin, unlock } from '../src/core/people'
import { sha256Hex } from '../src/core/chain'

let db: AppDb
const now = new Date('2026-12-21T01:00:00.000Z')
const input = { name: 'Juan Dela Cruz', position: 'Kagawad', personType: 'official' as const }

beforeEach(async () => {
  db = openDb(`test-${crypto.randomUUID()}`)
  await db.open()
})
afterEach(async () => {
  db.close()
  await db.delete()
})

async function dumpTables(): Promise<string> {
  const all: Record<string, unknown[]> = {}
  for (const t of db.tables) all[t.name] = await t.toArray()
  return JSON.stringify(all)
}

async function counts(): Promise<number[]> {
  return Promise.all(['people', 'cards', 'credentials', 'audit'].map((n) => db.table(n).count()))
}

test('stores neither the raw token nor the raw temporary PIN', async () => {
  const { token, tempPin, person } = await registerPerson(db, input, now)
  const dump = await dumpTables()
  expect(dump).not.toContain(token)
  expect(dump).not.toContain(`"${tempPin}"`)
  expect((await db.cards.toArray())[0]).toMatchObject({ personId: person.id, tokenHash: await sha256Hex(token), revokedAtUtc: null })
})

test('token is 22 base64url characters; new credential has mustChange true', async () => {
  const { token, tempPin, person } = await registerPerson(db, input, now)
  expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/)
  expect(tempPin).toMatch(/^\d{4}$/)
  expect(await db.credentials.get(person.id)).toMatchObject({ mustChange: true, failedAttempts: 0, lockedAtUtc: null })
  expect(await checkPin(db, person.id, tempPin, now)).toMatchObject({ kind: 'ok', mustChange: true })
})

test('registration records the person and its audit row', async () => {
  const { person } = await registerPerson(db, input, now)
  expect(person).toMatchObject({ ...input, createdAtUtc: now.toISOString() })
  expect(await db.people.get(person.id)).toEqual(person)
  expect(await db.audit.toArray()).toMatchObject([{
    actor: UNVERIFIED_OFFICER, action: 'person_registered', personId: person.id, reason: 'registered', atUtc: now.toISOString(),
  }])
})

test('name and position are trimmed; a blank one is rejected and nothing is saved', async () => {
  const { person } = await registerPerson(db, { ...input, name: '  Ana Reyes ', position: ' Tanod  ' }, now)
  expect(person).toMatchObject({ name: 'Ana Reyes', position: 'Tanod' })
  const before = await counts()
  await expect(registerPerson(db, { ...input, name: '   ' }, now)).rejects.toThrow()
  await expect(registerPerson(db, { ...input, position: '' }, now)).rejects.toThrow()
  expect(await counts()).toEqual(before)
})

test('two people with the same name can both be registered', async () => {
  const a = await registerPerson(db, input, now)
  const b = await registerPerson(db, input, now)
  expect(a.person.id).not.toBe(b.person.id)
  expect(await db.people.count()).toBe(2)
})

test('reissue revokes the old card and leaves exactly one active card', async () => {
  const { person, token } = await registerPerson(db, input, now)
  const later = new Date('2026-12-22T01:00:00.000Z')
  const { token: next } = await reissueCard(db, person.id, ' lost card ', later)
  expect(next).toMatch(/^[A-Za-z0-9_-]{22}$/)
  expect(next).not.toBe(token)
  const oldHash = await sha256Hex(token)
  const cards = await db.cards.where('personId').equals(person.id).toArray()
  expect(cards).toHaveLength(2)
  const old = cards.find((c) => c.tokenHash === oldHash)!
  expect(old.revokedAtUtc).toBe(later.toISOString())
  const active = cards.filter((c) => c.revokedAtUtc === null)
  expect(active).toHaveLength(1)
  expect(active[0].tokenHash).toBe(await sha256Hex(next))
  expect(await dumpTables()).not.toContain(next)
})

test('unlock keeps the PIN; resetPin clears the lock, sets mustChange, and the old PIN fails', async () => {
  const { person, tempPin } = await registerPerson(db, input, now)
  for (let i = 0; i < 3; i++) await checkPin(db, person.id, tempPin === '0000' ? '1111' : '0000', now)
  expect(await checkPin(db, person.id, tempPin, now)).toEqual({ kind: 'locked' })

  await unlock(db, person.id, 'came to office', now)
  expect(await db.credentials.get(person.id)).toMatchObject({ failedAttempts: 0, lockedAtUtc: null })
  expect(await checkPin(db, person.id, tempPin, now)).toMatchObject({ kind: 'ok', mustChange: true })

  const bad = tempPin === '0000' ? '1111' : '0000'
  for (let i = 0; i < 3; i++) await checkPin(db, person.id, bad, now)
  const { tempPin: fresh } = await resetPin(db, person.id, 'forgot', now)
  expect(await db.credentials.get(person.id)).toMatchObject({ mustChange: true, failedAttempts: 0, lockedAtUtc: null })
  if (fresh !== tempPin) expect(await checkPin(db, person.id, tempPin, now)).toMatchObject({ kind: 'wrong' })
  expect(await checkPin(db, person.id, fresh, now)).toMatchObject({ kind: 'ok', mustChange: true })
})

test('reissue, reset and unlock reject a blank reason, and record actor, time and reason in audit', async () => {
  const { person } = await registerPerson(db, input, now)
  const before = await counts()
  for (const act of [reissueCard, resetPin, unlock]) {
    await expect(act(db, person.id, '   ', now)).rejects.toThrow()
  }
  expect(await counts()).toEqual(before)

  const t = new Date('2026-12-22T03:00:00.000Z')
  await reissueCard(db, person.id, '  lost  ', t)
  await resetPin(db, person.id, ' forgot ', t)
  await unlock(db, person.id, 'asked', t)
  expect((await db.audit.toArray()).slice(1)).toMatchObject([
    { actor: UNVERIFIED_OFFICER, action: 'card_reissued', personId: person.id, reason: 'lost', atUtc: t.toISOString() },
    { actor: UNVERIFIED_OFFICER, action: 'pin_reset', personId: person.id, reason: 'forgot', atUtc: t.toISOString() },
    { actor: UNVERIFIED_OFFICER, action: 'unlocked', personId: person.id, reason: 'asked', atUtc: t.toISOString() },
  ])
})

test('an unknown person throws in every action and nothing is written', async () => {
  const before = await counts()
  await expect(reissueCard(db, 'nobody', 'x', now)).rejects.toThrow()
  await expect(resetPin(db, 'nobody', 'x', now)).rejects.toThrow()
  await expect(unlock(db, 'nobody', 'x', now)).rejects.toThrow()
  expect(await counts()).toEqual(before)
})

test('listPeople is ordered by name and shows who is locked', async () => {
  const b = await registerPerson(db, { ...input, name: 'Berto' }, now)
  await registerPerson(db, { ...input, name: 'Ana' }, now)
  for (let i = 0; i < 3; i++) await checkPin(db, b.person.id, b.tempPin === '0000' ? '1111' : '0000', now)
  const list = await listPeople(db)
  expect(list.map((x) => [x.person.name, x.locked])).toEqual([['Ana', false], ['Berto', true]])
})

test('listPeople ignores case and accents, and sorts Ñ as its own letter after N', async () => {
  for (const name of ['zed', 'Ña', 'bea', 'Olga', 'Ana', 'Nz', 'Álvaro']) await registerPerson(db, { ...input, name }, now)
  expect((await listPeople(db)).map((x) => x.person.name)).toEqual(['Álvaro', 'Ana', 'bea', 'Nz', 'Ña', 'Olga', 'zed'])
})

test('reissueCards gives each person one active card and one audit row, in the given order', async () => {
  const a = await registerPerson(db, { ...input, name: 'Ana' }, now)
  const b = await registerPerson(db, { ...input, name: 'Berto' }, now)
  const c = await registerPerson(db, { ...input, name: 'Carla' }, now)
  const later = new Date('2026-12-22T01:00:00.000Z')
  const issued = await reissueCards(db, [c.person.id, a.person.id], ' new design ', later)
  expect(issued.map((x) => x.person)).toEqual([c.person, a.person])
  expect(new Set(issued.map((x) => x.token)).size).toBe(2)
  for (const { person, token } of issued) {
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/)
    const cards = await db.cards.where('personId').equals(person.id).toArray()
    expect(cards).toHaveLength(2)
    expect(cards.filter((x) => x.revokedAtUtc === null).map((x) => x.tokenHash)).toEqual([await sha256Hex(token)])
    expect(cards.filter((x) => x.revokedAtUtc !== null).map((x) => x.revokedAtUtc)).toEqual([later.toISOString()])
    expect(await dumpTables()).not.toContain(token)
  }
  expect(await db.cards.where('personId').equals(b.person.id).toArray()).toMatchObject([{ revokedAtUtc: null }])
  expect((await db.audit.toArray()).slice(3)).toMatchObject(
    [c, a].map((x) => ({ actor: UNVERIFIED_OFFICER, action: 'card_reissued', personId: x.person.id, reason: 'new design', atUtc: later.toISOString() })),
  )
})

test('reissueCards writes nothing for an unknown ID among valid ones, a blank reason or an empty list', async () => {
  const a = await registerPerson(db, input, now)
  const b = await registerPerson(db, input, now)
  const before = await dumpTables()
  await expect(reissueCards(db, [a.person.id, 'nobody', b.person.id], 'x', now)).rejects.toThrow('unknown person')
  await expect(reissueCards(db, [a.person.id], '  ', now)).rejects.toThrow('a reason is required')
  await expect(reissueCards(db, [], 'x', now)).rejects.toThrow('no people')
  expect(await dumpTables()).toBe(before)
})

test('reissueCards issues a repeated ID once', async () => {
  const a = await registerPerson(db, input, now)
  const b = await registerPerson(db, input, now)
  const issued = await reissueCards(db, [b.person.id, a.person.id, b.person.id], 'x', now)
  expect(issued.map((x) => x.person.id)).toEqual([b.person.id, a.person.id])
  expect(await db.cards.count()).toBe(4)
  expect(await db.audit.count()).toBe(4)
})
