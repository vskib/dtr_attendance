import { beforeEach, expect, test } from 'vitest'
import { openDb, getDeviceId, type AppDb, type LogEntry } from '../src/core/db'

let db: AppDb
beforeEach(async () => {
  db = openDb(`test-${crypto.randomUUID()}`)
  await db.open()
})

test('device ID is created once', async () => {
  expect(await getDeviceId(db)).toBe(await getDeviceId(db))
})

test('log and audit rows cannot be updated or deleted through the app database', async () => {
  const entry: LogEntry = {
    v: 1, seq: 1, id: 'e1', personId: 'p1', type: 'scan', slot: 'am_in',
    atUtc: '2026-12-21T00:03:00.000Z', localDate: '2026-12-21', deviceId: 'd1',
    replaces: null, prevHash: '0'.repeat(64), hash: 'a'.repeat(64),
  }
  await db.log.add(entry)
  await db.audit.add({ atUtc: entry.atUtc, actor: 'system', action: 'locked_out', personId: 'p1', reason: 'test' })
  await expect(db.log.update(1, { slot: 'pm_out' })).rejects.toThrow(/append-only/)
  await expect(db.log.delete(1)).rejects.toThrow(/append-only/)
  await expect(db.audit.delete(1)).rejects.toThrow(/append-only/)
})
