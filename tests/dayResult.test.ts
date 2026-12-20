import { expect, test } from 'vitest'
import { dayResult } from '../src/core/dayResult'
import type { Duty, Slot } from '../src/core/db'
import type { DayDuty } from '../src/core/schedule'

const DATE = '2026-12-21'
const split: Duty = [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '17:00' }]
const evening: Duty = [{ start: '14:00', end: '22:00' }]
const acrossNoon: Duty = [{ start: '06:00', end: '14:00' }]
const afternoon: Duty = [{ start: '13:00', end: '17:00' }]

const regular = (duty: Duty): DayDuty => ({ duty, regular: true, assigned: false, reason: null })
const dayOff: DayDuty = { duty: null, regular: false, assigned: false, reason: null }
const assigned = (duty: Duty): DayDuty => ({ duty, regular: false, assigned: true, reason: 'Covered for Juan' })

/** A Philippine time on DATE (or another date). */
const ph = (time: string, date = DATE) => new Date(`${date}T${time.length === 5 ? `${time}:00` : time}+08:00`)
const NEXT_DAY = ph('09:00', '2026-12-22')

function result(day: DayDuty, scans: [Slot, string][], now = NEXT_DAY, registeredOn = '2026-12-01') {
  return dayResult({ day, special: null, entries: scans.map(([slot, t]) => ({ slot, atUtc: ph(t).toISOString() })), date: DATE, registeredOn, now })
}

test('a full day on time', () => {
  expect(result(regular(split), [['am_in', '07:55'], ['am_out', '12:01'], ['pm_in', '13:00'], ['pm_out', '17:00']]))
    .toEqual({ status: 'present', lateMin: 0, earlyMin: 0, missing: [], offSchedule: false })
})

test('late and early are whole minutes with seconds ignored', () => {
  expect(result(regular(split), [['am_in', '08:00:59']]).lateMin).toBe(0)
  expect(result(regular(split), [['am_in', '08:01']]).lateMin).toBe(1)
  expect(result(regular(split), [['pm_out', '16:45']]).earlyMin).toBe(15)
})

test('both blocks add up', () => {
  expect(result(regular(split), [['am_in', '08:10'], ['am_out', '11:50'], ['pm_in', '13:05'], ['pm_out', '16:57']]))
    .toMatchObject({ lateMin: 15, earlyMin: 13 })
})

test('a 2 PM to 10 PM duty is measured from its PM times', () => {
  expect(result(regular(evening), [['pm_in', '13:50'], ['pm_out', '22:05']]))
    .toEqual({ status: 'present', lateMin: 0, earlyMin: 0, missing: [], offSchedule: false })
  expect(result(regular(evening), [['pm_in', '14:07'], ['pm_out', '21:30']])).toMatchObject({ lateMin: 7, earlyMin: 30 })
})

test('no scans: notYet until the last block ends, then absent', () => {
  expect(result(regular(split), [], ph('16:59:59')).status).toBe('notYet')
  expect(result(regular(split), [], ph('17:00')).status).toBe('absent')
  expect(result(regular(split), [], NEXT_DAY).status).toBe('absent')
  expect(result(regular(split), [], ph('23:00', '2026-12-20')).status).toBe('notYet') // a future date
})

test('never absent on the registration day or earlier', () => {
  expect(result(regular(split), [], NEXT_DAY, DATE).status).toBe('notYet')
  expect(result(regular(split), [], NEXT_DAY, '2026-12-22').status).toBe('notYet')
  expect(result(regular(split), [], NEXT_DAY, '2026-12-20').status).toBe('absent')
})

test('an unassigned scan on a day off is present, off schedule and not measured', () => {
  expect(result(dayOff, [['am_in', '10:30'], ['am_out', '11:00']]))
    .toEqual({ status: 'present', lateMin: 0, earlyMin: 0, missing: [], offSchedule: true })
})

test('an assigned duty on a day off is off schedule and measured', () => {
  expect(result(assigned(split), [['am_in', '08:12'], ['am_out', '12:00'], ['pm_in', '13:00'], ['pm_out', '17:00']]))
    .toEqual({ status: 'present', lateMin: 12, earlyMin: 0, missing: [], offSchedule: true })
  expect(result(assigned(split), [])).toEqual({ status: 'absent', lateMin: 0, earlyMin: 0, missing: [], offSchedule: true })
})

test('no duty and no scans is off, also when a regular duty was removed', () => {
  expect(result(dayOff, [])).toEqual({ status: 'off', lateMin: 0, earlyMin: 0, missing: [], offSchedule: false })
  expect(result({ ...dayOff, regular: true, reason: 'Holiday' }, [])).toMatchObject({ status: 'off', offSchedule: false })
})

test('a scan on a regular day whose duty was taken off is off schedule and not measured', () => {
  expect(result({ ...dayOff, regular: true, reason: 'Holiday' }, [['am_in', '10:00']]))
    .toEqual({ status: 'present', lateMin: 0, earlyMin: 0, missing: [], offSchedule: true })
})

test('missing scans are listed as soon as the duty is over', () => {
  expect(result(regular(split), [['am_in', '08:00']]).missing).toEqual(['am_out', 'pm_in', 'pm_out'])
  expect(result(regular(split), [['am_in', '08:00']], ph('16:59:59')).missing).toEqual([])
  expect(result(regular(split), [['am_in', '08:00']], ph('17:00')).missing).toEqual(['am_out', 'pm_in', 'pm_out'])
  expect(result(regular(split), [['am_in', '08:00']], ph('23:00', '2026-12-20')).missing).toEqual([]) // the device clock was set back
  expect(result(regular(evening), [['pm_in', '14:00']]).missing).toEqual(['pm_out'])
})

test('one block corrected after the scans: the earliest and latest scans stand in for empty times', () => {
  // both of the block's own times are empty
  expect(result(regular(evening), [['am_in', '14:10'], ['am_out', '21:40']]))
    .toMatchObject({ lateMin: 10, earlyMin: 20, missing: [] })
  // only the departure is empty
  expect(result(regular(acrossNoon), [['am_in', '06:05'], ['am_out', '13:45']]))
    .toMatchObject({ lateMin: 5, earlyMin: 15, missing: [] })
  // only the arrival is empty
  expect(result(regular(acrossNoon), [['pm_in', '12:30'], ['pm_out', '14:00']]))
    .toMatchObject({ lateMin: 390, earlyMin: 0, missing: [] })
})

test('one scan never stands in for both arrival and departure', () => {
  expect(result(regular(evening), [['am_in', '14:10']])).toMatchObject({ lateMin: 0, earlyMin: 0, missing: ['pm_in', 'pm_out'] })
  // the PM arrival is also the latest scan, so there is no departure
  expect(result(regular(afternoon), [['am_in', '08:00'], ['am_out', '12:00'], ['pm_in', '13:03']]))
    .toMatchObject({ lateMin: 3, earlyMin: 0, missing: ['pm_out'] })
})

test('while the duty is running, a scan made before the correction is not taken as the departure', () => {
  const scans: [Slot, string][] = [['am_in', '06:00'], ['am_out', '12:00']]
  expect(result(regular(acrossNoon), scans, ph('12:30')).earlyMin).toBe(0)
  expect(result(regular(acrossNoon), scans, ph('14:00')).earlyMin).toBe(120)
})
