import { sha256Hex } from './chain'
import type { AppDb } from './db'

/** Every append-only table. The primary key of each is `seq`. */
export const SEQ_TABLES = ['log', 'audit', 'schedules', 'dutyChanges', 'notes', 'specialDays', 'corrections', 'decisions', 'dtrApprovals', 'flags'] as const
const BATCH = 200

export interface ServerRecord { id: string; kind: string; body: unknown }
export type Send = (batch: ServerRecord[]) => Promise<void>

/** A log entry has its own ID. Anything else is named by its content, so sending it twice changes nothing. */
async function recordOf(kind: string, body: object): Promise<ServerRecord> {
  const id = kind === 'log' ? (body as { id: string }).id : await sha256Hex(JSON.stringify(body))
  return { id: `${kind}:${id}`, kind, body }
}

const metaValue = async <T>(db: AppDb, key: string, fallback: T) => ((await db.meta.get(key))?.value as T | undefined) ?? fallback

async function unsentPeople(db: AppDb): Promise<ServerRecord[]> {
  const sent = new Set(await metaValue<string[]>(db, 'sync:sent', []))
  const all = [
    ...(await Promise.all((await db.people.toArray()).map((p) => recordOf('people', p)))),
    ...(await Promise.all((await db.cards.toArray()).map((c) => recordOf('cards', c)))), // a revoked card is a new record
  ]
  return all.filter((r) => !sent.has(r.id))
}

export async function pendingCount(db: AppDb): Promise<number> {
  let count = (await unsentPeople(db)).length
  for (const table of SEQ_TABLES) count += await db.table(table).where(':id').above(await metaValue(db, `sync:${table}`, 0)).count()
  return count
}

/** Sends everything not yet confirmed, in order. Progress is saved after each batch that the server accepts. */
export async function syncAll(db: AppDb, send: Send): Promise<void> {
  const people = await unsentPeople(db)
  for (let i = 0; i < people.length; i += BATCH) {
    const batch = people.slice(i, i + BATCH)
    await send(batch)
    const sent = await metaValue<string[]>(db, 'sync:sent', [])
    await db.meta.put({ key: 'sync:sent', value: [...sent, ...batch.map((r) => r.id)] })
  }
  for (const table of SEQ_TABLES) {
    for (;;) {
      const after = await metaValue(db, `sync:${table}`, 0)
      const rows: { seq: number }[] = await db.table(table).where(':id').above(after).limit(BATCH).toArray()
      if (rows.length === 0) break
      await send(await Promise.all(rows.map((r) => recordOf(table, r))))
      await db.meta.put({ key: `sync:${table}`, value: rows[rows.length - 1].seq })
    }
  }
}

export interface SyncState { on: boolean; lastUtc: string | null; error: string | null; pending: number }

export async function syncState(db: AppDb): Promise<SyncState> {
  return {
    on: await metaValue(db, 'sync:on', false),
    lastUtc: await metaValue<string | null>(db, 'sync:last', null),
    error: await metaValue<string | null>(db, 'sync:error', null),
    pending: await pendingCount(db),
  }
}
