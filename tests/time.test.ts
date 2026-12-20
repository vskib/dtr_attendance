import { expect, test } from 'vitest'
import { addDays, dateInWords, dateWithDay, formatLocalTime, toLocalDate } from '../src/core/time'

test('uses Philippine time whatever the device zone is', () => {
  // Guard: on a PC in the Philippines this test proves nothing unless the override took effect.
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/New_York')
  expect(toLocalDate(new Date('2026-12-20T15:59:59.999Z'))).toBe('2026-12-20')
  expect(toLocalDate(new Date('2026-12-20T16:00:00.000Z'))).toBe('2026-12-21')
  expect(toLocalDate(new Date('2026-12-31T16:00:00.000Z'))).toBe('2027-01-01')
  expect(formatLocalTime(new Date('2026-12-21T00:03:00.000Z'))).toBe('8:03 AM')
  expect(formatLocalTime(new Date('2026-12-20T16:05:00.000Z'))).toBe('12:05 AM')
  expect(formatLocalTime(new Date('2026-12-21T04:00:00.000Z'))).toBe('12:00 PM')
})

test('addDays crosses months and years', () => {
  expect(addDays('2026-12-21', 1)).toBe('2026-12-22')
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
})

test('dates in words do not depend on the time zone of the device', () => {
  expect(dateInWords('2027-01-04')).toBe('January 4, 2027')
  expect(dateWithDay('2026-12-21')).toBe('Monday, December 21, 2026')
})
