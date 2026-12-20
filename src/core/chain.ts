import type { Table } from 'dexie'
import { getDeviceId, type AppDb, type LogEntry, type LogHead, type Slot } from './db'
import { toLocalDate } from './time'

export const GENESIS_HASH = '0'.repeat(64)

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** The exact text that is hashed: 11 values joined by line feeds, no trailing line feed. */
export function canonicalEntry(e: Omit<LogEntry, 'hash'>): string {
  return [
    e.v, e.seq, e.id, e.personId, e.type, e.slot, e.atUtc, e.localDate, e.deviceId, e.replaces ?? '', e.prevHash,
  ].join('\n')
}

export interface EntryDraft { personId: string; type: 'scan' | 'manual'; slot: Slot; at: Date; replaces: string | null }

const HEAD_KEY = 'logHead'

/** decide() is called again if another write lands first; null means write nothing. */
export async function appendEntry(
  db: AppDb,
  decide: () => Promise<EntryDraft | null>,
  also?: { tables: Table[]; write: (entry: LogEntry) => Promise<unknown> }, // saved together with the entry, or not at all
): Promise<LogEntry | null> {
  const deviceId = await getDeviceId(db)
  for (;;) {
    const head = (await db.meta.get(HEAD_KEY))?.value as LogHead | undefined
    const draft = await decide()
    if (!draft) return null

    const body: Omit<LogEntry, 'hash'> = {
      v: 1,
      seq: (head?.seq ?? 0) + 1,
      id: crypto.randomUUID(),
      personId: draft.personId,
      type: draft.type,
      slot: draft.slot,
      atUtc: draft.at.toISOString(),
      localDate: toLocalDate(draft.at),
      deviceId,
      replaces: draft.replaces,
      prevHash: head?.hash ?? GENESIS_HASH,
    }
    const entry: LogEntry = { ...body, hash: await sha256Hex(canonicalEntry(body)) }

    const saved = await db.transaction('rw', [db.log, db.meta, ...(also?.tables ?? [])], async () => {
      const current = (await db.meta.get(HEAD_KEY))?.value as LogHead | undefined
      if (current?.seq !== head?.seq || current?.hash !== head?.hash) return false
      await db.log.add(entry)
      await db.meta.put({ key: HEAD_KEY, value: { seq: entry.seq, hash: entry.hash } satisfies LogHead })
      await also?.write(entry)
      return true
    })
    if (saved) return entry
  }
}

export type ChainResult = { ok: true; count: number } | { ok: false; seq: number } // seq = first bad position

export async function verifyChain(entries: LogEntry[], head: LogHead | null): Promise<ChainResult> {
  let prevHash = GENESIS_HASH
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    const { hash, ...body } = e
    if (e.v !== 1 || e.seq !== i + 1 || e.prevHash !== prevHash || hash !== await sha256Hex(canonicalEntry(body))) {
      return { ok: false, seq: i + 1 }
    }
    prevHash = hash
  }
  const n = entries.length
  if (!head) return n === 0 ? { ok: true, count: 0 } : { ok: false, seq: n }
  if (head.seq !== n) return { ok: false, seq: Math.min(head.seq, n) + 1 }
  if (head.hash !== prevHash) return { ok: false, seq: n }
  return { ok: true, count: n }
}

export async function verifyDbChain(db: AppDb): Promise<ChainResult> {
  const { entries, head } = await db.transaction('r', db.log, db.meta, async () => ({
    entries: await db.log.orderBy('seq').toArray(),
    head: ((await db.meta.get(HEAD_KEY))?.value as LogHead | undefined) ?? null,
  }))
  return verifyChain(entries, head)
}
