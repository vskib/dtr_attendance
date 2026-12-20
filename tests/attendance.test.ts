import { afterEach, beforeEach, expect, test } from 'vitest'
import { clockIn, identifyCard } from '../src/core/attendance'
import { verifyDbChain } from '../src/core/chain'
import { openDb, type AppDb } from '../src/core/db'
import { checkPin, makeCredential } from '../src/core/pin'
import { registerPerson, reissueCard } from '../src/core/people'

let db: AppDb
const PIN = '4821'
const base = new Date('2026-12-21T00:00:00.000Z') // 8:00 AM in the Philippines
const at = (ms: number) => () => new Date(base.getTime() + ms)
const HOUR = 3_600_000

beforeEach(async () => {
  db = openDb(`test-${crypto.randomUUID()}`)
  await db.open()
})
afterEach(async () => {
  db.close()
  await db.delete()
})

/** A person who already has their own PIN. */
async function enrolled() {
  const r = await registerPerson(db, { name: 'Juan', position: 'Kagawad', personType: 'official' }, base)
  await db.credentials.put(await makeCredential(r.person.id, PIN, false))
  return r
}

test('four scans fill am_in, am_out, pm_in, pm_out; a fifth gives dayFull and saves nothing', async () => {
  const { token, person } = await enrolled()
  const slots: string[] = []
  for (let i = 0; i < 4; i++) {
    const r = await clockIn(db, { token, pin: PIN }, at(i * HOUR))
    expect(r.kind).toBe('recorded')
    if (r.kind === 'recorded') slots.push(r.slot)
  }
  expect(slots).toEqual(['am_in', 'am_out', 'pm_in', 'pm_out'])
  expect(await clockIn(db, { token, pin: PIN }, at(4 * HOUR))).toEqual({ kind: 'dayFull', person })
  expect(await identifyCard(db, token, at(4 * HOUR)())).toEqual({ kind: 'dayFull', person })
  expect(await db.log.count()).toBe(4)
})

test('slots start again at am_in on the next Philippine date', async () => {
  const { token } = await enrolled()
  const first = await clockIn(db, { token, pin: PIN }, () => new Date('2026-12-21T15:59:00.000Z')) // 11:59 PM
  const second = await clockIn(db, { token, pin: PIN }, () => new Date('2026-12-21T16:01:00.000Z')) // 12:01 AM next day
  expect(first).toMatchObject({ kind: 'recorded', slot: 'am_in' })
  expect(second).toMatchObject({ kind: 'recorded', slot: 'am_in' })
  expect((await db.log.toArray()).map((e) => e.localDate)).toEqual(['2026-12-21', '2026-12-22'])
})

test('repeat at 59,999 ms is tooSoon; at 60,000 ms it records', async () => {
  const { token, person } = await enrolled()
  await clockIn(db, { token, pin: PIN }, at(0))
  expect(await clockIn(db, { token, pin: PIN }, at(59_999))).toEqual({ kind: 'tooSoon', person })
  expect(await db.log.count()).toBe(1)
  expect(await clockIn(db, { token, pin: PIN }, at(60_000))).toMatchObject({ kind: 'recorded', slot: 'am_out' })
})

test('a clock set back 2 hours still records', async () => {
  const { token } = await enrolled()
  await clockIn(db, { token, pin: PIN }, at(0))
  const r = await clockIn(db, { token, pin: PIN }, at(-2 * HOUR))
  expect(r).toMatchObject({ kind: 'recorded', slot: 'am_out' })
})

test('the saved time is the same reading that was checked', async () => {
  const { token } = await enrolled()
  const r = await clockIn(db, { token, pin: PIN }, at(5 * HOUR))
  expect(r).toMatchObject({ kind: 'recorded', atUtc: at(5 * HOUR)().toISOString() })
  expect((await db.log.toArray())[0].atUtc).toBe(at(5 * HOUR)().toISOString())
})

test('same clock-in submitted twice at once saves one entry and the chain verifies', async () => {
  const { token } = await enrolled()
  const results = await Promise.all([1, 2].map(() => clockIn(db, { token, pin: PIN }, at(0))))
  expect(results.map((r) => r.kind).sort()).toEqual(['recorded', 'tooSoon'])
  expect(await db.log.count()).toBe(1)
  expect(await verifyDbChain(db)).toMatchObject({ ok: true, count: 1 })
})

test('unknown token, a web link and empty text give unknownCard', async () => {
  await enrolled()
  for (const token of ['nope', 'https://example.com/?t=abc', '']) {
    expect(await identifyCard(db, token, base)).toEqual({ kind: 'unknownCard' })
    expect(await clockIn(db, { token, pin: PIN }, at(0))).toEqual({ kind: 'unknownCard' })
  }
  expect(await db.log.count()).toBe(0)
})

test("a reissued person's old card gives revokedCard, even with the right PIN", async () => {
  const { token, person } = await enrolled()
  const fresh = await reissueCard(db, person.id, 'lost card', base)
  expect(await clockIn(db, { token, pin: PIN }, at(0))).toEqual({ kind: 'revokedCard' })
  expect(await clockIn(db, { token: fresh.token, pin: PIN }, at(0))).toMatchObject({ kind: 'recorded' })
})

test('a locked person is refused at identifyCard, before the PIN', async () => {
  const { token, person } = await enrolled()
  for (let i = 0; i < 3; i++) await checkPin(db, person.id, '0000', base)
  expect(await identifyCard(db, token, base)).toEqual({ kind: 'locked', person })
  expect(await clockIn(db, { token, pin: PIN }, at(0))).toEqual({ kind: 'locked', person })
  expect(await db.log.count()).toBe(0)
})

test('a good card for someone who may clock in asks for the PIN', async () => {
  const { token, person } = await enrolled()
  expect(await identifyCard(db, token, base)).toEqual({ kind: 'askPin', person })
})

test('wrong PIN saves no entry', async () => {
  const { token } = await enrolled()
  expect(await clockIn(db, { token, pin: '0000' }, at(0))).toEqual({ kind: 'wrongPin', attemptsLeft: 2 })
  expect(await db.log.count()).toBe(0)
})

test('temporary PIN: gives mustChangePin with no entry; with a valid newPin it records and the new PIN works next time', async () => {
  const { token, tempPin } = await registerPerson(db, { name: 'Ana', position: 'Clerk', personType: 'staff' }, base)
  expect(await clockIn(db, { token, pin: tempPin }, at(0))).toEqual({ kind: 'mustChangePin' })
  expect(await db.log.count()).toBe(0)
  expect(await clockIn(db, { token, pin: tempPin, newPin: '7305' }, at(0))).toMatchObject({ kind: 'recorded', slot: 'am_in' })
  expect(await clockIn(db, { token, pin: '7305' }, at(HOUR))).toMatchObject({ kind: 'recorded', slot: 'am_out' })
})

test('a newPin is ignored when no change is needed', async () => {
  const { token } = await enrolled()
  expect(await clockIn(db, { token, pin: PIN, newPin: 'x' }, at(0))).toMatchObject({ kind: 'recorded' })
  expect(await clockIn(db, { token, pin: PIN }, at(HOUR))).toMatchObject({ kind: 'recorded' })
})

test('newPin equal to the temporary PIN, or not 4 digits, gives badNewPin with no entry', async () => {
  const { token, tempPin } = await registerPerson(db, { name: 'Ana', position: 'Clerk', personType: 'staff' }, base)
  for (const newPin of [tempPin, '12', 'abcd', '']) {
    expect(await clockIn(db, { token, pin: tempPin, newPin }, at(0))).toEqual({ kind: 'badNewPin' })
  }
  expect(await db.log.count()).toBe(0)
  expect(await db.audit.count()).toBe(1) // only person_registered: the temporary PIN stays in force
  expect(await checkPin(db, (await db.people.toArray())[0].id, tempPin, base)).toEqual({ kind: 'ok', mustChange: true })
})

test('first-use submitted twice at once saves exactly one entry and the chain verifies', async () => {
  const { token, tempPin } = await registerPerson(db, { name: 'Ana', position: 'Clerk', personType: 'staff' }, base)
  const results = await Promise.all([1, 2].map(() => clockIn(db, { token, pin: tempPin, newPin: '7305' }, at(0))))
  expect(results.map((r) => r.kind).sort()).toEqual(['recorded', 'tooSoon'])
  expect(await db.log.count()).toBe(1)
  expect(await verifyDbChain(db)).toMatchObject({ ok: true, count: 1 })
  expect(await clockIn(db, { token, pin: '7305' }, at(HOUR))).toMatchObject({ kind: 'recorded' })
})
