import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openDb, type AppDb, type LogEntry } from '../src/core/db'
import {
  GENESIS_HASH, appendEntry, canonicalEntry, sha256Hex, verifyChain, verifyDbChain, type EntryDraft,
} from '../src/core/chain'

let db: AppDb
let dbName: string
beforeEach(async () => {
  dbName = `test-${crypto.randomUUID()}`
  db = openDb(dbName)
  await db.open()
})
afterEach(async () => {
  vi.restoreAllMocks()
  db.close()
  await db.delete()
})

function draft(minute: number): EntryDraft {
  return {
    personId: '22222222-2222-4222-8222-222222222222', type: 'scan', slot: 'am_in',
    at: new Date(Date.UTC(2026, 11, 21, 0, minute)), replaces: null,
  }
}

async function appendThree(): Promise<void> {
  for (let i = 0; i < 3; i++) await appendEntry(db, async () => draft(i))
}

/** Runs a change through the raw IndexedDB handle, since the app database refuses. */
function raw(store: string, run: (s: IDBObjectStore) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.backendDB().transaction(store, 'readwrite')
    run(tx.objectStore(store))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

test('hash format is fixed', async () => {
  const text = canonicalEntry({ v: 1, seq: 1, id: '11111111-1111-4111-8111-111111111111',
    personId: '22222222-2222-4222-8222-222222222222', type: 'scan', slot: 'am_in',
    atUtc: '2026-12-21T00:03:00.000Z', localDate: '2026-12-21',
    deviceId: '33333333-3333-4333-8333-333333333333', replaces: null, prevHash: GENESIS_HASH })
  expect(await sha256Hex(text)).toBe('e22bb003ad48b5678fec7f5ed92a01f8ecb0df59ee6407f154b758bc24edaf90')
})

test('intact chain verifies', async () => {
  await appendThree()
  const entries = await db.log.orderBy('seq').toArray()
  expect(entries[0].prevHash).toBe(GENESIS_HASH)
  expect(entries[1].prevHash).toBe(entries[0].hash)
  expect(entries[2].prevHash).toBe(entries[1].hash)
  expect(entries[0].localDate).toBe('2026-12-21')
  expect(await verifyDbChain(db)).toEqual({ ok: true, count: 3 })
})

test('changed past entry is detected', async () => {
  await appendThree()
  const e2 = (await db.log.get(2)) as LogEntry
  await raw('log', (s) => { s.put({ ...e2, atUtc: '2026-12-21T05:00:00.000Z' }) })
  expect(await verifyDbChain(db)).toEqual({ ok: false, seq: 2 })
})

test('a changed newest entry with a recomputed hash is detected', async () => {
  await appendThree()
  const e3 = (await db.log.get(3)) as LogEntry
  const { hash: _old, ...body } = { ...e3, atUtc: '2026-12-21T05:00:00.000Z' }
  const changed = { ...body, hash: await sha256Hex(canonicalEntry(body)) }
  await raw('log', (s) => { s.put(changed) })
  expect(await verifyDbChain(db)).toEqual({ ok: false, seq: 3 })
})

test('deleted past entry is detected', async () => {
  await appendThree()
  await raw('log', (s) => { s.delete(2) })
  expect(await verifyDbChain(db)).toEqual({ ok: false, seq: 2 })
})

test('deleted newest entry is detected', async () => {
  await appendThree()
  await raw('log', (s) => { s.delete(3) })
  expect(await verifyDbChain(db)).toEqual({ ok: false, seq: 3 })
})

test('entries with no saved head are detected', async () => {
  await appendThree()
  const entries = await db.log.orderBy('seq').toArray()
  expect(await verifyChain(entries, null)).toEqual({ ok: false, seq: 3 })
})

test('a saved head with no entries is detected', async () => {
  expect(await verifyChain([], { seq: 1, hash: 'a'.repeat(64) })).toEqual({ ok: false, seq: 1 })
})

test('a wrong format version is detected', async () => {
  await appendThree()
  const entries = await db.log.orderBy('seq').toArray()
  const bad = entries.map((e) => (e.seq === 2 ? { ...e, v: 2 as unknown as 1 } : e))
  expect(await verifyChain(bad, await db.meta.get('logHead').then((r) => r!.value as { seq: number; hash: string })))
    .toEqual({ ok: false, seq: 2 })
})

test('10 appends at once give seq 1..10 and a valid chain', async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => appendEntry(db, async () => draft(i))))
  const seqs = (await db.log.orderBy('seq').toArray()).map((e) => e.seq)
  expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  expect(await verifyDbChain(db)).toEqual({ ok: true, count: 10 })
})

test('decide returning null writes nothing', async () => {
  expect(await appendEntry(db, async () => null)).toBeNull()
  expect(await db.log.count()).toBe(0)
  expect(await db.meta.get('logHead')).toBeUndefined()
})

test('if decide throws, the error propagates and nothing is written', async () => {
  await expect(appendEntry(db, async () => { throw new Error('nope') })).rejects.toThrow('nope')
  expect(await db.log.count()).toBe(0)
})

test('if saving the head fails, the entry is not saved either', async () => {
  await appendThree()
  vi.spyOn(db.meta, 'put').mockRejectedValueOnce(new Error('disk full'))
  await expect(appendEntry(db, async () => draft(9))).rejects.toThrow('disk full')
  expect(await db.log.count()).toBe(3)
  expect(await verifyDbChain(db)).toEqual({ ok: true, count: 3 })
})

test('empty log verifies as ok with count 0', async () => {
  expect(await verifyDbChain(db)).toEqual({ ok: true, count: 0 })
})
