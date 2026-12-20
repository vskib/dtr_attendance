import { afterEach, beforeEach, expect, test } from 'vitest'
import { appendEntry } from '../src/core/chain'
import { listDay, type DayRow } from '../src/core/dayList'
import { openDb, type AppDb, type Duty, type Slot } from '../src/core/db'
import { listPeople, registerPerson } from '../src/core/people'
import { changeDuty, setNote } from '../src/core/schedule'
import { dayLabels, dutyText } from '../src/ui/dayLabels'

const MONDAY = '2026-12-21'
const evening: Duty = [{ start: '14:00', end: '22:00' }]
/** A Philippine time on that Monday (or another date). */
const ph = (time: string, date = MONDAY) => new Date(`${date}T${time}:00+08:00`)

let db: AppDb
beforeEach(async () => {
  db = openDb(`test-${crypto.randomUUID()}`)
  await db.open()
})
afterEach(async () => {
  db.close()
  await db.delete()
})

async function person(name: string, at = ph('09:00', '2026-12-01')): Promise<string> {
  return (await registerPerson(db, { name, position: 'Tanod', personType: 'tanod' }, at)).person.id
}
async function scan(personId: string, slot: Slot, time: string, date = MONDAY) {
  await appendEntry(db, async () => ({ personId, type: 'scan', slot, at: ph(time, date), replaces: null }))
}
const rowsOn = (date: string, now: Date) => listDay(db, date, now)
const labels = async (date: string, now: Date) => {
  const [row] = await rowsOn(date, now)
  return dayLabels(row, date, now).map((l) => l.text)
}

test('people are sorted like the people list, with their own scans in order', async () => {
  const c = await person('carla Santos')
  const a = await person('Ana Reyes')
  await person('Berto Cruz')
  await scan(c, 'am_in', '08:12')
  await scan(a, 'am_in', '07:55')
  await scan(c, 'am_out', '12:00')
  await scan(c, 'am_in', '08:00', '2026-12-18') // another day
  const rows = await rowsOn(MONDAY, ph('12:30'))
  expect(rows.map((r) => r.person.name)).toEqual((await listPeople(db)).map((r) => r.person.name))
  expect(rows.map((r) => r.person.name)).toEqual(['Ana Reyes', 'Berto Cruz', 'carla Santos'])
  expect(rows.map((r) => r.entries.map((e) => e.slot))).toEqual([['am_in'], [], ['am_in', 'am_out']])
  expect(rows[2].result).toMatchObject({ status: 'present', lateMin: 12 })
  expect(rows[1].result.status).toBe('notYet')
})

test('people registered after the date are left out, by the Philippine date', async () => {
  await person('Ana Reyes', ph('00:30', MONDAY)) // still December 20 in UTC
  await person('Berto Cruz', ph('23:30', '2026-12-20'))
  const names = async (date: string) => (await rowsOn(date, ph('09:00', '2026-12-22'))).map((r) => r.person.name)
  expect(await names('2026-12-19')).toEqual([])
  expect(await names('2026-12-20')).toEqual(['Berto Cruz'])
  expect(await names(MONDAY)).toEqual(['Ana Reyes', 'Berto Cruz'])
})

test('the newest note of that person and date counts, and a cleared note is empty', async () => {
  const a = await person('Ana Reyes')
  const b = await person('Berto Cruz')
  await setNote(db, a, MONDAY, 'first', ph('09:00'))
  await setNote(db, a, MONDAY, 'second', ph('08:00')) // saved later, though the clock was set back
  await setNote(db, a, '2026-12-22', 'another day', ph('10:00'))
  await setNote(db, b, MONDAY, 'to clear', ph('09:00'))
  await setNote(db, b, MONDAY, '', ph('09:01'))
  expect((await rowsOn(MONDAY, ph('12:00'))).map((r) => r.note)).toEqual(['second', ''])
})

test('the changed duty and its reason are in the row', async () => {
  const a = await person('Ana Reyes')
  await changeDuty(db, [a], '2026-12-20', evening, 'Covered for Juan', ph('09:00'))
  const [row] = await rowsOn('2026-12-20', ph('09:00'))
  expect(row.day).toEqual({ duty: evening, regular: false, assigned: true, reason: 'Covered for Juan' })
  expect(dutyText(row.day.duty).replace(/\u00a0/g, ' ')).toBe('2:00 PM to 10:00 PM')
})

test('duty in words', () => {
  expect(dutyText(null)).toBe('No duty')
  expect(dutyText([{ start: '08:00', end: '12:00' }, { start: '13:00', end: '17:00' }])).toBe('8:00\u00a0AM\u00a0to\u00a012:00\u00a0PM, 1:00\u00a0PM\u00a0to\u00a05:00\u00a0PM')
})

test('labels with no scans', async () => {
  const a = await person('Ana Reyes', ph('07:00'))
  expect(await labels(MONDAY, ph('16:59'))).toEqual(['Not in yet'])
  expect(await labels(MONDAY, ph('17:00'))).toEqual(['Added this day']) // never absent on the day they were added
  expect(await labels(MONDAY, ph('09:00', '2026-12-22'))).toEqual(['Added this day'])
  expect(await labels('2026-12-22', ph('17:00'))).toEqual(['Scheduled'])
  expect(await labels('2026-12-22', ph('08:30', '2026-12-22'))).toEqual(['Not in yet'])
  expect(await labels('2026-12-22', ph('17:00', '2026-12-22'))).toEqual(['Absent'])
  expect(await labels('2026-12-26', ph('17:00'))).toEqual([]) // a Saturday
  await changeDuty(db, [a], '2026-12-26', evening, 'Covered for Juan', ph('09:00'))
  expect(await labels('2026-12-26', ph('17:00'))).toEqual(['Scheduled', 'Not on regular schedule'])
})

test('labels with scans', async () => {
  const a = await person('Ana Reyes')
  await scan(a, 'am_in', '07:55')
  expect(await labels(MONDAY, ph('09:00'))).toEqual(['On time'])
  await scan(a, 'am_out', '12:00')
  expect(await labels(MONDAY, ph('18:00'))).toEqual(['Missing: PM arrival, PM departure'])
  await scan(a, 'pm_in', '13:12')
  expect(await labels(MONDAY, ph('14:00'))).toEqual(['Late 12 min'])
  expect(await labels(MONDAY, ph('17:00'))).toEqual(['Late 12 min', 'Missing: PM departure'])
  await scan(a, 'pm_out', '16:45')
  expect(await labels(MONDAY, ph('17:00'))).toEqual(['Late 12 min', 'Left early 15 min'])
})

test('work on a day off is not called on time', async () => {
  const a = await person('Ana Reyes')
  await scan(a, 'am_in', '10:00', '2026-12-20')
  expect(await labels('2026-12-20', ph('09:00'))).toEqual(['Not on regular schedule'])
  await changeDuty(db, [a], '2026-12-20', [{ start: '10:00', end: '12:00' }], 'Covered for Juan', ph('09:00'))
  await scan(a, 'am_out', '12:00', '2026-12-20')
  expect(await labels('2026-12-20', ph('09:00'))).toEqual(['On time', 'Not on regular schedule'])
})

test('the whole day is read in one transaction', async () => {
  const a = await person('Ana Reyes')
  let reading: Promise<DayRow[]> | undefined
  await db.transaction('r', [db.people, db.log, db.schedules, db.dutyChanges, db.notes, db.specialDays], async () => {
    reading = listDay(db, MONDAY, ph('09:00')) // joins a transaction over exactly these tables
    expect((await reading)[0].person.id).toBe(a)
  })
})
