import { actorName, requireRole } from './actor'
import { verifyChain } from './chain'
import type { AppDb, Card, Credential, LogEntry, LogHead, Person } from './db'
import { makeCredential, randomTempPin } from './pin'
import { SEQ_TABLES } from './sync'

const FORMAT = 'barangay-dtr-backup'
const TABLES = ['people', 'cards', ...SEQ_TABLES] as const
type Tables = Record<(typeof TABLES)[number], unknown[]>

/** Everything except PINs, offline sign-ins and this device's own settings. */
export async function exportBackup(db: AppDb, now: Date): Promise<string> {
  requireRole('officer')
  return db.transaction('r', db.tables, async () => {
    const tables = {} as Tables
    for (const name of TABLES) tables[name] = await db.table(name).toArray()
    const logHead = (await db.meta.get('logHead'))?.value ?? null
    const dtrTypes = (await db.meta.get('dtrTypes'))?.value ?? null
    return JSON.stringify({ format: FORMAT, version: 1, exportedAtUtc: now.toISOString(), tables, logHead, dtrTypes })
  })
}

/** A message the officer can act on. */
export class RestoreProblem extends Error {}

export async function isEmptyDevice(db: AppDb): Promise<boolean> {
  return (await db.people.count()) + (await db.log.count()) + (await db.audit.count()) === 0
}

/**
 * Only onto a device with no records, and only if the chain is whole. Cards keep working;
 * everyone gets a new temporary PIN, returned once so it can be handed out.
 */
export async function restoreBackup(db: AppDb, text: string, now: Date): Promise<{ person: Person; tempPin: string }[]> {
  requireRole('officer')
  let file: { format?: string; version?: number; tables?: Tables; logHead?: LogHead | null; dtrTypes?: unknown }
  try {
    file = JSON.parse(text)
  } catch {
    throw new RestoreProblem('This is not a backup file.')
  }
  const { tables } = file
  if (file.format !== FORMAT || file.version !== 1 || !tables || !TABLES.every((t) => Array.isArray(tables[t]))) {
    throw new RestoreProblem('This is not a backup file.')
  }
  const log = [...(tables.log as LogEntry[])].sort((a, b) => a.seq - b.seq)
  const chain = await verifyChain(log, file.logHead ?? null)
  if (!chain.ok) throw new RestoreProblem(`The records in this file were changed (entry ${chain.seq}). Nothing was restored.`)

  const people = tables.people as Person[]
  const cards = tables.cards as Card[]
  if (cards.some((c) => !people.some((p) => p.id === c.personId))) throw new RestoreProblem('This backup file is incomplete.')
  // hashed before the transaction, which would not stay open while waiting
  const issued: { person: Person; tempPin: string }[] = []
  const credentials: Credential[] = []
  for (const person of people.filter((p) => !p.removedAtUtc)) {
    const tempPin = randomTempPin()
    credentials.push(await makeCredential(person.id, tempPin, true))
    issued.push({ person, tempPin })
  }

  await db.transaction('rw', db.tables, async () => {
    if (!(await isEmptyDevice(db))) throw new RestoreProblem('This device already has records. Restore only onto an empty device.')
    for (const name of TABLES) await db.table(name).bulkAdd(tables[name])
    await db.credentials.bulkAdd(credentials)
    if (file.logHead) await db.meta.put({ key: 'logHead', value: file.logHead })
    if (Array.isArray(file.dtrTypes)) await db.meta.put({ key: 'dtrTypes', value: file.dtrTypes })
    await db.audit.add({ atUtc: now.toISOString(), actor: actorName(), action: 'restored', personId: '*', reason: 'restored from a backup file' })
  })
  return issued
}

export interface BackupSummary { people: number; entries: number; from: string | null; to: string | null }

/** What a restore would bring back, shown before doing it. */
export function previewBackup(text: string): BackupSummary {
  try {
    const { tables } = JSON.parse(text) as { tables: { people: Person[]; log: LogEntry[] } }
    const dates = tables.log.map((e) => e.localDate).sort()
    return { people: tables.people.filter((p) => !p.removedAtUtc).length, entries: tables.log.length, from: dates[0] ?? null, to: dates[dates.length - 1] ?? null }
  } catch {
    throw new RestoreProblem('This is not a backup file.')
  }
}
