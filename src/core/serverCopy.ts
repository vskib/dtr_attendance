import { RestoreProblem } from './backup'
import { SEQ_TABLES } from './sync'

export interface StoredRecord { n: number; kind: string; body: Record<string, unknown> }

/** Turns the server's records into the same text a backup file holds, so both restore the same way. */
export function backupFromRecords(records: StoredRecord[], now: Date): string {
  const ordered = [...records].sort((a, b) => a.n - b.n)
  const tables: Record<string, Record<string, unknown>[]> = {}
  // every edit, removal and revoked card was sent as a new record: the newest one counts
  for (const kind of ['people', 'cards']) {
    const newest = new Map<unknown, Record<string, unknown>>()
    for (const r of ordered) if (r.kind === kind) newest.set(r.body.id, r.body)
    tables[kind] = [...newest.values()]
  }
  for (const kind of SEQ_TABLES) {
    const rows = ordered.filter((r) => r.kind === kind).map((r) => r.body).sort((a, b) => Number(a.seq) - Number(b.seq))
    if (rows.some((row, i) => i > 0 && row.seq === rows[i - 1].seq)) {
      throw new RestoreProblem('The server holds records from two devices that were used at the same time, so it cannot be restored automatically. Ask whoever set up the server.')
    }
    tables[kind] = rows
  }
  const last = tables.log[tables.log.length - 1]
  return JSON.stringify({
    format: 'barangay-dtr-backup', version: 1, exportedAtUtc: now.toISOString(), tables,
    logHead: last ? { seq: last.seq, hash: last.hash } : null, dtrTypes: null,
  })
}
