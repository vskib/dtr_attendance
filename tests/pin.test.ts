import { afterEach, beforeEach, expect, test } from 'vitest'
import { openDb, type AppDb } from '../src/core/db'
import { PIN_ITERATIONS, changePin, checkPin, isValidPin, makeCredential, randomTempPin } from '../src/core/pin'

let db: AppDb
let dbName: string
const id = '11111111-1111-4111-8111-111111111111'
const now = new Date('2026-12-21T01:00:00.000Z')
const right = '4821'
const wrong = '0000'
const cardId = 'card-1'

beforeEach(async () => {
  dbName = `test-${crypto.randomUUID()}`
  db = openDb(dbName)
  await db.open()
  await db.credentials.put(await makeCredential(id, right, false))
  await db.cards.add({ id: cardId, personId: id, tokenHash: 'h', issuedAtUtc: now.toISOString(), revokedAtUtc: null })
})
afterEach(async () => {
  db.close()
  await db.delete()
})

const auditRows = () => db.audit.toArray()

test('isValidPin accepts exactly four digits', () => {
  for (const ok of ['0000', '1234', '9999']) expect(isValidPin(ok)).toBe(true)
  for (const bad of ['', '123', '12345', 'abcd', '12a4', ' 123', '123 ', '１２３４', '1234\n']) expect(isValidPin(bad)).toBe(false)
})

test('randomTempPin gives four digits and varies', () => {
  const pins = new Set(Array.from({ length: 50 }, () => randomTempPin()))
  for (const p of pins) expect(isValidPin(p)).toBe(true)
  expect(pins.size).toBeGreaterThan(1)
})

test('makeCredential stores iterations, hex salt and hash, and the given flag', async () => {
  const c = await makeCredential(id, right, true)
  expect(c).toMatchObject({ personId: id, iterations: PIN_ITERATIONS, mustChange: true, failedAttempts: 0, lockedAtUtc: null })
  expect(c.salt).toMatch(/^[0-9a-f]{32}$/)
  expect(c.hash).toMatch(/^[0-9a-f]{64}$/)
})

test('the right PIN is accepted with its mustChange flag', async () => {
  expect(await checkPin(db, id, right, now)).toMatchObject({ kind: 'ok', mustChange: false })
  await db.credentials.put(await makeCredential(id, right, true))
  expect(await checkPin(db, id, right, now)).toMatchObject({ kind: 'ok', mustChange: true })
})

test('third wrong PIN locks, and the right PIN is then refused', async () => {
  expect(await checkPin(db, id, wrong, now)).toEqual({ kind: 'wrong', attemptsLeft: 2 })
  expect(await checkPin(db, id, wrong, now)).toEqual({ kind: 'wrong', attemptsLeft: 1 })
  expect(await checkPin(db, id, wrong, now)).toEqual({ kind: 'locked' })
  expect(await checkPin(db, id, right, now)).toEqual({ kind: 'locked' })
  expect(await db.credentials.get(id)).toMatchObject({ failedAttempts: 3, lockedAtUtc: now.toISOString() })
  const rows = await auditRows()
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ actor: 'system', action: 'locked_out', personId: id, reason: '3 wrong PINs', atUtc: now.toISOString() })
})

test('wrong attempts survive closing and reopening the database', async () => {
  await checkPin(db, id, wrong, now)
  await checkPin(db, id, wrong, now)
  db.close()
  db = openDb(dbName)
  await db.open()
  expect(await checkPin(db, id, wrong, now)).toEqual({ kind: 'locked' })
})

test('3 wrong PINs submitted at once still lock', async () => {
  const results = await Promise.all([wrong, wrong, wrong].map((p) => checkPin(db, id, p, now)))
  expect(results.filter((r) => r.kind === 'locked')).toHaveLength(1)
  expect(await checkPin(db, id, right, now)).toEqual({ kind: 'locked' })
  expect(await auditRows()).toHaveLength(1)
})

test('a correct PIN resets the count', async () => {
  await checkPin(db, id, wrong, now)
  await checkPin(db, id, wrong, now)
  expect(await checkPin(db, id, right, now)).toMatchObject({ kind: 'ok', mustChange: false })
  expect(await checkPin(db, id, wrong, now)).toEqual({ kind: 'wrong', attemptsLeft: 2 })
})

test('two people with the same PIN have different salts and hashes', async () => {
  const a = await makeCredential('a', right, false)
  const b = await makeCredential('b', right, false)
  expect(a.salt).not.toBe(b.salt)
  expect(a.hash).not.toBe(b.hash)
})

async function verified(): Promise<{ credentialHash: string; cardId: string }> {
  return { credentialHash: (await db.credentials.get(id))!.hash, cardId }
}

test('checkPin reports the hash of the credential it verified', async () => {
  const result = await checkPin(db, id, right, now)
  expect(result).toEqual({ kind: 'ok', mustChange: false, credentialHash: (await db.credentials.get(id))!.hash })
})

test('changePin sets the new PIN, clears mustChange and writes an audit row', async () => {
  await db.credentials.put(await makeCredential(id, right, true))
  expect(await changePin(db, id, '7305', now, await verified())).toEqual({ kind: 'changed' })
  expect(await db.credentials.get(id)).toMatchObject({ mustChange: false, failedAttempts: 0, lockedAtUtc: null })
  expect(await checkPin(db, id, right, now)).toEqual({ kind: 'wrong', attemptsLeft: 2 })
  expect(await checkPin(db, id, '7305', now)).toMatchObject({ kind: 'ok', mustChange: false })
  expect((await auditRows()).at(-1)).toMatchObject({ actor: 'employee', action: 'pin_changed', personId: id, reason: 'first use', atUtc: now.toISOString() })
})

test('changePin rejects an invalid PIN and writes nothing', async () => {
  const before = await db.credentials.get(id)
  await expect(changePin(db, id, '12', now, await verified())).rejects.toThrow()
  expect(await db.credentials.get(id)).toEqual(before)
  expect(await auditRows()).toHaveLength(0)
})

test('an unknown person throws and writes nothing', async () => {
  await expect(checkPin(db, 'nobody', right, now)).rejects.toThrow()
  await expect(changePin(db, 'nobody', '1234', now, { credentialHash: 'x', cardId })).rejects.toThrow()
  expect(await db.credentials.count()).toBe(1)
  expect(await auditRows()).toHaveLength(0)
})

test('checkPin uses the new credential when it is replaced while deriving', async () => {
  const replacement = await makeCredential(id, '7305', false)
  const pending = checkPin(db, id, right, now)
  await db.credentials.put(replacement)
  expect(await pending).toEqual({ kind: 'wrong', attemptsLeft: 2 })
  expect(await checkPin(db, id, '7305', now)).toMatchObject({ kind: 'ok', mustChange: false })
})

test('changePin on a locked person returns locked and changes nothing', async () => {
  const v = await verified()
  for (let i = 0; i < 3; i++) await checkPin(db, id, wrong, now)
  const credential = await db.credentials.get(id)
  const audit = await auditRows()
  expect(await changePin(db, id, '7305', now, v)).toEqual({ kind: 'locked' })
  expect(await db.credentials.get(id)).toEqual(credential)
  expect(await auditRows()).toEqual(audit)
})

test('changePin with a revoked card returns revokedCard and changes nothing', async () => {
  await db.cards.update(cardId, { revokedAtUtc: now.toISOString() })
  const before = await db.credentials.get(id)
  expect(await changePin(db, id, '7305', now, await verified())).toEqual({ kind: 'revokedCard' })
  expect(await db.credentials.get(id)).toEqual(before)
  expect(await auditRows()).toHaveLength(0)
})

test('changePin with a credential that is not the verified one returns stale and writes nothing', async () => {
  const v = await verified()
  const reset = await makeCredential(id, '1357', true)
  await db.credentials.put(reset)
  expect(await changePin(db, id, '7305', now, v)).toEqual({ kind: 'stale' })
  expect(await db.credentials.get(id)).toEqual(reset)
  expect(await auditRows()).toHaveLength(0)
})

test('changePin racing a reset while it derives does not overwrite the reset', async () => {
  await db.credentials.put(await makeCredential(id, right, true))
  const v = await verified()
  const reset = await makeCredential(id, '1357', true)
  const pending = changePin(db, id, '7305', now, v)
  await db.credentials.put(reset)
  expect(await pending).toEqual({ kind: 'stale' })
  expect(await db.credentials.get(id)).toEqual(reset)
  expect(await auditRows()).toHaveLength(0)
})
