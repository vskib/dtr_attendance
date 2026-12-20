import Dexie from 'dexie'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { verifyDbChain } from '../src/core/chain'
import { openDb, type AppDb, type Duty, type Week } from '../src/core/db'
import { registerPerson } from '../src/core/people'
import { DEFAULT_WEEK, changeDuty, dutyOn, dutyProblem, setNote, setSchedule, upcomingSchedules, weekOn } from '../src/core/schedule'
import { formatHHMM, localMinutes, weekday } from '../src/core/time'

let db: AppDb
const now = new Date('2026-12-21T01:00:00.000Z') // Monday 2026-12-21, 9:00 AM in the Philippines
const input = { name: 'Juan Dela Cruz', position: 'Kagawad', personType: 'official' as const }
const afternoon: Duty = [{ start: '14:00', end: '22:00' }]
const afternoonWeek: Week = [null, afternoon, afternoon, afternoon, afternoon, afternoon, null]

beforeEach(async () => {
  db = openDb(`test-${crypto.randomUUID()}`)
  await db.open()
})
afterEach(async () => {
  db.close()
  await db.delete()
})

async function person(): Promise<string> {
  return (await registerPerson(db, input, now)).person.id
}

test('a version 1 database opens with everything kept and the chain verifying', async () => {
  const name = `test-${crypto.randomUUID()}`
  const old = new Dexie(name)
  old.version(1).stores({
    people: 'id, name',
    cards: 'id, &tokenHash, personId',
    credentials: 'personId',
    log: 'seq, &id, personId, [personId+localDate]',
    audit: '++seq, personId',
    meta: 'key',
  })
  await old.open()
  const p = { id: 'p1', name: 'Ana', position: 'Tanod', personType: 'tanod', createdAtUtc: now.toISOString() }
  const c = { id: 'c1', personId: 'p1', tokenHash: 'h1', issuedAtUtc: now.toISOString(), revokedAtUtc: null }
  const e = {
    v: 1, seq: 1, id: 'e1', personId: 'p1', type: 'scan', slot: 'am_in', atUtc: now.toISOString(),
    localDate: '2026-12-21', deviceId: 'd1', replaces: null, prevHash: '0'.repeat(64), hash: '',
  }
  const { sha256Hex, canonicalEntry } = await import('../src/core/chain')
  e.hash = await sha256Hex(canonicalEntry({ ...e } as never))
  await old.table('people').add(p)
  await old.table('cards').add(c)
  await old.table('log').add(e)
  await old.table('meta').put({ key: 'logHead', value: { seq: 1, hash: e.hash } })
  old.close()

  const upgraded = openDb(name)
  try {
    await upgraded.open()
    expect(await upgraded.people.toArray()).toEqual([p])
    expect(await upgraded.cards.toArray()).toEqual([c])
    expect(await upgraded.log.toArray()).toEqual([e])
    expect(await verifyDbChain(upgraded)).toEqual({ ok: true, count: 1 })
    expect(await upgraded.schedules.count()).toBe(0)
  } finally {
    upgraded.close()
    await upgraded.delete()
  }
})

test('with no schedule, Monday to Friday has the default hours and Sunday has none', async () => {
  const id = await person()
  expect(await dutyOn(db, id, '2026-12-21')).toEqual({
    duty: [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '17:00' }],
    regular: true, assigned: false, reason: null,
  })
  expect(await dutyOn(db, id, '2026-12-20')).toEqual({ duty: null, regular: false, assigned: false, reason: null })
  expect(await weekOn(db, id, '2026-12-21')).toEqual(DEFAULT_WEEK)
})

test('a new week applies from its start date and earlier days keep the old duty', async () => {
  const id = await person()
  await setSchedule(db, [id], afternoonWeek, '2026-12-28', now)
  expect((await dutyOn(db, id, '2026-12-21')).duty).toEqual(DEFAULT_WEEK[1])
  expect((await dutyOn(db, id, '2026-12-28')).duty).toEqual(afternoon)
  expect(await weekOn(db, id, '2026-12-28')).toEqual(afternoonWeek)
  expect(await weekOn(db, id, '2026-12-27')).toEqual(DEFAULT_WEEK)
})

test('two weeks with the same start date: the one saved later counts', async () => {
  const id = await person()
  const other: Duty = [{ start: '06:00', end: '10:00' }]
  await setSchedule(db, [id], afternoonWeek, '2026-12-21', now)
  await setSchedule(db, [id], [null, other, null, null, null, null, null], '2026-12-21', now)
  expect((await dutyOn(db, id, '2026-12-21')).duty).toEqual(other)
  expect((await dutyOn(db, id, '2026-12-22')).duty).toBeNull()
})

test('upcomingSchedules gives the start dates after a date, oldest first, each once', async () => {
  const a = await person()
  const b = await person()
  const other = await person()
  await setSchedule(db, [a, b], afternoonWeek, '2027-02-01', now)
  await setSchedule(db, [a, other], afternoonWeek, '2027-01-04', now)
  await setSchedule(db, [a], DEFAULT_WEEK, '2027-01-04', now)
  await setSchedule(db, [a], afternoonWeek, '2026-12-21', now)
  expect(await upcomingSchedules(db, [a], '2026-12-21')).toEqual([
    { personId: a, from: '2027-01-04' },
    { personId: a, from: '2027-02-01' },
  ])
  expect(await upcomingSchedules(db, [a], '2027-01-04')).toEqual([{ personId: a, from: '2027-02-01' }])
  expect(await upcomingSchedules(db, [a], '2027-02-01')).toEqual([])
  const both = await upcomingSchedules(db, [a, b, a], '2026-12-21')
  expect(both.map((u) => u.from)).toEqual(['2027-01-04', '2027-02-01', '2027-02-01'])
  expect(both.filter((u) => u.personId === b)).toEqual([{ personId: b, from: '2027-02-01' }])
})

test('upcomingSchedules leaves out a later week equal to the one in force just before it', async () => {
  const a = await person()
  await setSchedule(db, [a], DEFAULT_WEEK, '2027-01-04', now) // the same as having no schedule
  await setSchedule(db, [a], afternoonWeek, '2027-02-01', now)
  await setSchedule(db, [a], afternoonWeek, '2027-03-01', now)
  await setSchedule(db, [a], DEFAULT_WEEK, '2027-04-05', now)
  expect((await upcomingSchedules(db, [a], '2026-12-21')).map((u) => u.from)).toEqual(['2027-02-01', '2027-04-05'])
  expect((await upcomingSchedules(db, [a], '2027-02-01')).map((u) => u.from)).toEqual(['2027-04-05'])
  // on a tie the week saved last counts
  await setSchedule(db, [a], DEFAULT_WEEK, '2027-02-01', now)
  expect((await upcomingSchedules(db, [a], '2026-12-21')).map((u) => u.from)).toEqual(['2027-03-01', '2027-04-05'])
})

test('upcomingSchedules is empty with nothing saved and rejects a malformed date', async () => {
  const id = await person()
  expect(await upcomingSchedules(db, [id], '2026-12-21')).toEqual([])
  expect(await upcomingSchedules(db, [], '2026-12-21')).toEqual([])
  await expect(upcomingSchedules(db, [id], '')).rejects.toThrow('date')
})

test('a start date in the past is rejected and nothing is saved', async () => {
  const id = await person()
  await expect(setSchedule(db, [id], afternoonWeek, '2026-12-20', now)).rejects.toThrow('the start date cannot be in the past')
  expect(await db.schedules.count()).toBe(0)
  expect(await db.audit.count()).toBe(1) // only the registration
})

test('malformed dates are rejected by all three setters', async () => {
  const id = await person()
  for (const bad of ['2026-02-30', '2026-1-5', 'tomorrow', '']) {
    await expect(setSchedule(db, [id], afternoonWeek, bad, now)).rejects.toThrow('date')
    await expect(changeDuty(db, [id], bad, afternoon, 'why', now)).rejects.toThrow('date')
    await expect(setNote(db, id, bad, 'x', now)).rejects.toThrow('date')
  }
  expect(await db.schedules.count() + await db.dutyChanges.count() + await db.notes.count()).toBe(0)
})

test('a week must have seven days', async () => {
  const id = await person()
  await expect(setSchedule(db, [id], afternoonWeek.slice(0, 6), '2026-12-21', now)).rejects.toThrow('seven')
})

test('duty added on a Sunday is assigned but not regular', async () => {
  const id = await person()
  await changeDuty(db, [id], '2026-12-20', afternoon, 'flood watch', now)
  expect(await dutyOn(db, id, '2026-12-20')).toEqual({ duty: afternoon, regular: false, assigned: true, reason: 'flood watch' })
})

test('duty removed on a Monday leaves no duty; a second change wins', async () => {
  const id = await person()
  await changeDuty(db, [id], '2026-12-21', null, 'on leave', now)
  expect(await dutyOn(db, id, '2026-12-21')).toEqual({ duty: null, regular: true, assigned: false, reason: 'on leave' })
  await changeDuty(db, [id], '2026-12-21', afternoon, '  covering  ', now)
  expect(await dutyOn(db, id, '2026-12-21')).toEqual({ duty: afternoon, regular: true, assigned: true, reason: 'covering' })
  expect((await dutyOn(db, id, '2026-12-22')).assigned).toBe(false)
})

test('changeDuty accepts a past date and rejects a blank reason', async () => {
  const id = await person()
  await changeDuty(db, [id], '2026-01-05', afternoon, 'correction', now)
  await expect(changeDuty(db, [id], '2026-12-22', afternoon, '   ', now)).rejects.toThrow('a reason is required')
  expect(await db.dutyChanges.count()).toBe(1)
})

test('dutyProblem names what is wrong', () => {
  expect(dutyProblem([{ start: '14:00', end: '22:00' }])).toBeNull()
  expect(dutyProblem([{ start: '08:00', end: '12:00' }, { start: '12:00', end: '17:00' }])).toBeNull()
  expect(dutyProblem([{ start: '10:00', end: '10:00' }])).toMatch(/after/)
  expect(dutyProblem([{ start: '10:00', end: '09:00' }])).toMatch(/after/)
  const breakProblem = 'the break must end after it starts and fit inside the duty hours'
  expect(dutyProblem([{ start: '08:00', end: '12:00' }, { start: '11:00', end: '17:00' }])).toBe(breakProblem)
  expect(dutyProblem([{ start: '08:00', end: '07:00' }, { start: '13:00', end: '17:00' }])).toBe(breakProblem) // starts before the duty
  expect(dutyProblem([{ start: '08:00', end: '12:00' }, { start: '18:00', end: '17:00' }])).toBe(breakProblem) // ends after the duty
  expect(dutyProblem([{ start: '08:00', end: '12:00' }, { start: '13:00', end: '07:00' }])).toMatch(/each end time/) // the duty itself is reversed
  expect(dutyProblem([{ start: '8:00', end: '12:00' }])).toMatch(/time/)
  expect(dutyProblem([{ start: '08:00', end: '24:00' }])).toMatch(/time/)
  expect(dutyProblem([{ start: '08:00', end: '12:60' }])).toMatch(/time/)
})

test('setSchedule and changeDuty reject a duty with a problem', async () => {
  const id = await person()
  const bad: Duty = [{ start: '15:00', end: '14:00' }]
  await expect(setSchedule(db, [id], [null, bad, null, null, null, null, null], '2026-12-21', now)).rejects.toThrow(/after/)
  await expect(changeDuty(db, [id], '2026-12-21', bad, 'why', now)).rejects.toThrow(/after/)
  expect(await db.schedules.count() + await db.dutyChanges.count()).toBe(0)
})

test('an unknown person among three saves nothing for anyone', async () => {
  const a = await person()
  const b = await person()
  const before = await db.audit.count()
  await expect(setSchedule(db, [a, 'nobody', b], afternoonWeek, '2026-12-21', now)).rejects.toThrow('unknown person')
  await expect(changeDuty(db, [a, 'nobody', b], '2026-12-21', null, 'why', now)).rejects.toThrow('unknown person')
  await expect(setNote(db, 'nobody', '2026-12-21', 'x', now)).rejects.toThrow('unknown person')
  expect(await db.schedules.count() + await db.dutyChanges.count() + await db.notes.count()).toBe(0)
  expect(await db.audit.count()).toBe(before)
})

test('each save writes one audit row per person, duplicates counted once; no people is refused', async () => {
  const a = await person()
  const b = await person()
  const base = await db.audit.count()
  await setSchedule(db, [a, b, a], afternoonWeek, '2026-12-21', now)
  await changeDuty(db, [a, b], '2026-12-22', null, ' sick ', now)
  await setNote(db, a, '2026-12-22', ' fill-in ', now)
  await setNote(db, a, '2026-12-22', '  ', now)
  const rows = (await db.audit.toArray()).slice(base)
  expect(rows.map((r) => [r.action, r.personId, r.reason, r.actor])).toEqual([
    ['schedule_set', a, 'from 2026-12-21', 'officer (not signed in)'],
    ['schedule_set', b, 'from 2026-12-21', 'officer (not signed in)'],
    ['duty_changed', a, 'sick', 'officer (not signed in)'],
    ['duty_changed', b, 'sick', 'officer (not signed in)'],
    ['note_set', a, 'note set', 'officer (not signed in)'],
    ['note_set', a, 'note cleared', 'officer (not signed in)'],
  ])
  expect(await db.schedules.count()).toBe(2)
  expect((await db.notes.toArray()).map((n) => n.text)).toEqual(['fill-in', ''])
  await expect(setSchedule(db, [], afternoonWeek, '2026-12-21', now)).rejects.toThrow('no people')
  await expect(changeDuty(db, [], '2026-12-21', null, 'why', now)).rejects.toThrow('no people')
})

test('schedules, duty changes and notes cannot be updated or deleted', async () => {
  const id = await person()
  await setSchedule(db, [id], afternoonWeek, '2026-12-21', now)
  await changeDuty(db, [id], '2026-12-21', null, 'why', now)
  await setNote(db, id, '2026-12-21', 'hello', now)
  for (const t of [db.schedules, db.dutyChanges, db.notes]) {
    const seq = (await t.toArray())[0].seq as number
    await expect(t.update(seq, { atUtc: 'x' })).rejects.toThrow(/append-only/)
    await expect(t.delete(seq)).rejects.toThrow(/append-only/)
  }
})

test('dutyOn and weekOn work inside one read transaction', async () => {
  const id = await person()
  await setSchedule(db, [id], afternoonWeek, '2026-12-21', now)
  await changeDuty(db, [id], '2026-12-20', afternoon, 'watch', now)
  const [day, week] = await db.transaction('r', db.schedules, db.dutyChanges, async () => {
    const d = await dutyOn(db, id, '2026-12-20')
    const w = await weekOn(db, id, '2026-12-21')
    return [d, w] as const
  })
  expect(day.assigned).toBe(true)
  expect(week).toEqual(afternoonWeek)
})

test('time helpers', () => {
  expect(localMinutes(new Date('2026-12-21T05:05:00Z'))).toBe(785)
  expect(weekday('2026-12-20')).toBe(0)
  expect(weekday('2026-12-21')).toBe(1)
  expect(formatHHMM('13:05')).toBe('1:05 PM')
  expect(formatHHMM('00:00')).toBe('12:00 AM')
  expect(formatHHMM('12:30')).toBe('12:30 PM')
  expect(formatHHMM('08:00')).toBe('8:00 AM')
})
