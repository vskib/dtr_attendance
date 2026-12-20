import { expect, test } from 'vitest'
import { describeCheck } from '../src/ui/checkResult'

test('describes an intact log with the right wording for 0, 1 and 2 records', () => {
  expect(describeCheck({ ok: true, count: 0 })).toBe('All 0 records are intact')
  expect(describeCheck({ ok: true, count: 1 })).toBe('1 record is intact')
  expect(describeCheck({ ok: true, count: 2 })).toBe('All 2 records are intact')
})

test('describes a problem with the record number', () => {
  expect(describeCheck({ ok: false, seq: 7 })).toBe('Problem found at record 7')
})
