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

const TEMP = '1111'
/** A person who is still on a known temporary PIN. */
async function firstUse() {
  const r = await registerPerson(db, { name: 'Ana', position: 'Clerk', personType: 'staff' }, base)
  await db.credentials.put(await makeCredential(r.person.id, TEMP, true))
  return r
}

/** A clock that runs `onCall[n]` (not awaited) when it is read for the n-th time, to land a change at an exact step. */
function racingClock(onCall: Record<number, () => Promise<unknown>>) {
  let n = 0
  const started: Promise<unknown>[] = []
  return { now: () => { const f = onCall[++n]; if (f) started.push(f()); return new Date(base.getTime()) }, settle: () => Promise.all(started) }
}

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

test('the saved time is the one reading taken inside decide', async () => {
  const { token } = await enrolled()
  let calls = 0
  let last = new Date(0)
  const clock = () => (last = new Date(base.getTime() + ++calls * HOUR))
  const r = await clockIn(db, { token, pin: PIN }, clock)
  expect(r).toMatchObject({ kind: 'recorded', atUtc: last.toISOString() })
  expect((await db.log.toArray())[0].atUtc).toBe(last.toISOString())
  expect(calls).toBe(3)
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
  const { token } = await firstUse()
  const tempPin = TEMP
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
  const { token, person } = await firstUse()
  const tempPin = TEMP
  for (const newPin of [tempPin, '12', 'abcd', '']) {
    expect(await clockIn(db, { token, pin: tempPin, newPin }, at(0))).toEqual({ kind: 'badNewPin' })
  }
  expect(await db.log.count()).toBe(0)
  expect(await db.audit.count()).toBe(1) // only person_registered: the temporary PIN stays in force
  expect(await checkPin(db, person.id, tempPin, base)).toMatchObject({ kind: 'ok', mustChange: true })
})

test('first-use submitted twice at once saves exactly one entry and the chain verifies', async () => {
  const { token, person } = await firstUse()
  const tempPin = TEMP
  const results = await Promise.all([1, 2].map(() => clockIn(db, { token, pin: tempPin, newPin: '7305' }, at(0))))
  expect(results.map((r) => r.kind).sort()).toEqual(['recorded', 'tooSoon'])
  expect(await db.log.count()).toBe(1)
  expect(await verifyDbChain(db)).toMatchObject({ ok: true, count: 1 })
  expect(await clockIn(db, { token, pin: '7305' }, at(HOUR))).toMatchObject({ kind: 'recorded' })
})

// Clock reads in clockIn: 1 identifyCard, 2 checkPin, 3 changePin (first use) or decide, 4 decide (first use).
test('an officer reset during the PIN change is not overwritten and costs no attempt', async () => {
  const { token, person } = await firstUse()
  const reset = await makeCredential(person.id, '2468', true)
  const auditBefore = await db.audit.count()
  const clock = racingClock({ 3: () => db.credentials.put(reset) })
  expect(await clockIn(db, { token, pin: TEMP, newPin: '7305' }, clock.now)).toEqual({ kind: 'mustChangePin' })
  await clock.settle()
  expect(await db.credentials.get(person.id)).toEqual(reset)
  expect(await db.log.count()).toBe(0)
  expect(await db.audit.count()).toBe(auditBefore)
})

test('two first-use submissions with different newPins save one entry and one PIN change', async () => {
  const { token, person } = await firstUse()
  const results = await Promise.all(['7305', '8416'].map((newPin) => clockIn(db, { token, pin: TEMP, newPin }, at(0))))
  expect(results.map((r) => r.kind).sort()).toEqual(['recorded', 'wrongPin'])
  expect(await db.log.count()).toBe(1)
  expect((await db.audit.toArray()).filter((a) => a.action === 'pin_changed')).toHaveLength(1)
  expect(await db.credentials.get(person.id)).toMatchObject({ mustChange: false, lockedAtUtc: null })
  expect(await verifyDbChain(db)).toMatchObject({ ok: true, count: 1 })
})

test('a person locked during the PIN change gets locked, with nothing saved', async () => {
  const { token, person } = await firstUse()
  const lockedAtUtc = base.toISOString()
  const clock = racingClock({ 3: () => db.credentials.update(person.id, { lockedAtUtc, failedAttempts: 3 }) })
  const before = await db.credentials.get(person.id)
  expect(await clockIn(db, { token, pin: TEMP, newPin: '7305' }, clock.now)).toEqual({ kind: 'locked', person })
  await clock.settle()
  expect(await db.credentials.get(person.id)).toEqual({ ...before, lockedAtUtc, failedAttempts: 3 })
  expect(await db.log.count()).toBe(0)
  expect((await db.audit.toArray()).filter((a) => a.action === 'pin_changed')).toHaveLength(0)
})

test('a card reissued during the PIN check on first use gives revokedCard and changes nothing', async () => {
  const { token, person } = await firstUse()
  const clock = racingClock({ 2: () => reissueCard(db, person.id, 'lost card', base) })
  const before = await db.credentials.get(person.id)
  const auditBefore = (await db.audit.count()) + 1 // the reissue itself
  expect(await clockIn(db, { token, pin: TEMP, newPin: '7305' }, clock.now)).toEqual({ kind: 'revokedCard' })
  await clock.settle()
  expect(await db.credentials.get(person.id)).toEqual(before)
  expect(await db.log.count()).toBe(0)
  expect(await db.audit.count()).toBe(auditBefore)
})

test('a card reissued during the PIN check on the normal path gives revokedCard and saves nothing', async () => {
  const { token, person } = await enrolled()
  const clock = racingClock({ 2: () => reissueCard(db, person.id, 'lost card', base) })
  expect(await clockIn(db, { token, pin: PIN }, clock.now)).toEqual({ kind: 'revokedCard' })
  await clock.settle()
  expect(await db.log.count()).toBe(0)
  expect((await db.audit.toArray()).map((a) => a.action)).toEqual(['person_registered', 'card_reissued'])
  expect(await db.credentials.get(person.id)).toMatchObject({ failedAttempts: 0, lockedAtUtc: null })
})

test('a person locked just before the append gets locked and nothing is saved', async () => {
  const { token, person } = await enrolled()
  const lockedAtUtc = base.toISOString()
  const clock = racingClock({ 3: () => db.credentials.update(person.id, { lockedAtUtc, failedAttempts: 3 }) })
  expect(await clockIn(db, { token, pin: PIN }, clock.now)).toEqual({ kind: 'locked', person })
  await clock.settle()
  expect(await db.log.count()).toBe(0)
  expect(await db.credentials.get(person.id)).toMatchObject({ lockedAtUtc, failedAttempts: 3 })
  expect(await db.audit.count()).toBe(1)
})

test('an officer reset after the PIN was verified does not refuse that clock-in', async () => {
  const { token, person } = await enrolled()
  const reset = await makeCredential(person.id, '2468', true)
  const clock = racingClock({ 3: () => db.credentials.put(reset) })
  expect(await clockIn(db, { token, pin: PIN }, clock.now)).toMatchObject({ kind: 'recorded' })
  await clock.settle()
  expect(await db.log.count()).toBe(1)
  expect(await db.credentials.get(person.id)).toEqual(reset)
})
