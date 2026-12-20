import Dexie, { type EntityTable } from 'dexie'

export type PersonType = 'official' | 'staff' | 'tanod' | 'bhw' | 'other'
export type Slot = 'am_in' | 'am_out' | 'pm_in' | 'pm_out'
export const SLOTS: readonly Slot[] = ['am_in', 'am_out', 'pm_in', 'pm_out']

export interface Person { id: string; name: string; position: string; personType: PersonType; createdAtUtc: string }
export interface Card { id: string; personId: string; tokenHash: string; issuedAtUtc: string; revokedAtUtc: string | null }
export interface Credential {
  personId: string
  salt: string // hex
  hash: string // hex
  iterations: number
  mustChange: boolean
  failedAttempts: number
  lockedAtUtc: string | null
}
export interface LogEntry {
  v: 1
  seq: number
  id: string
  personId: string
  type: 'scan' | 'manual'
  slot: Slot
  atUtc: string
  localDate: string
  deviceId: string
  replaces: string | null
  prevHash: string
  hash: string
}
export type AuditAction =
  | 'person_registered' | 'card_reissued' | 'pin_reset' | 'pin_changed' | 'unlocked' | 'locked_out'
  | 'schedule_set' | 'duty_changed' | 'note_set' | 'special_day_set' | 'dtr_printed'
export interface AuditRow { seq?: number; atUtc: string; actor: string; action: AuditAction; personId: string; reason: string }
export interface LogHead { seq: number; hash: string }
export interface Block { start: string; end: string } // 'HH:MM', 24-hour
export type Duty = [Block] | [Block, Block]
export type Week = (Duty | null)[] // 7 items, index 0 = Sunday
export interface ScheduleRow { seq?: number; personId: string; from: string; week: Week; atUtc: string }
export interface DutyChangeRow { seq?: number; personId: string; date: string; duty: Duty | null; reason: string; atUtc: string }
export interface NoteRow { seq?: number; personId: string; date: string; text: string; atUtc: string }
export type SpecialKind = 'holiday' | 'leave' | 'field'
/** personId '*' = everyone; kind null clears what was set before for the same personId. */
export interface SpecialDayRow { seq?: number; date: string; personId: string; kind: SpecialKind | null; reason: string; atUtc: string }
export interface MetaRow { key: string; value: unknown }

export class AppDb extends Dexie {
  people!: EntityTable<Person, 'id'>
  cards!: EntityTable<Card, 'id'>
  credentials!: EntityTable<Credential, 'personId'>
  log!: EntityTable<LogEntry, 'seq'>
  audit!: EntityTable<AuditRow, 'seq'>
  meta!: EntityTable<MetaRow, 'key'>
  schedules!: EntityTable<ScheduleRow, 'seq'>
  dutyChanges!: EntityTable<DutyChangeRow, 'seq'>
  notes!: EntityTable<NoteRow, 'seq'>
  specialDays!: EntityTable<SpecialDayRow, 'seq'>

  constructor(name: string) {
    // 'strict' asks the browser to confirm a save only after writing it to disk, so a power cut is less likely to lose one
    super(name, { chromeTransactionDurability: 'strict' })
    this.version(1).stores({
      people: 'id, name',
      cards: 'id, &tokenHash, personId',
      credentials: 'personId',
      log: 'seq, &id, personId, [personId+localDate]',
      audit: '++seq, personId',
      meta: 'key',
    })
    // version 1 stays as declared above; devices that already hold it upgrade with all rows kept
    this.version(2).stores({
      schedules: '++seq, personId',
      dutyChanges: '++seq, personId, date',
      notes: '++seq, date',
    })
    this.version(3).stores({ specialDays: '++seq, date' })
    for (const table of [this.log, this.audit, this.schedules, this.dutyChanges, this.notes, this.specialDays]) {
      table.hook('updating', () => { throw new Error('append-only') })
      table.hook('deleting', () => { throw new Error('append-only') })
    }
  }
}

export function openDb(name = 'barangay-dtr'): AppDb {
  return new AppDb(name)
}

/** Created once per device and kept in meta. */
export async function getDeviceId(db: AppDb): Promise<string> {
  return db.transaction('rw', db.meta, async () => {
    const row = await db.meta.get('deviceId')
    if (row) return row.value as string
    const id = crypto.randomUUID()
    await db.meta.put({ key: 'deviceId', value: id })
    return id
  })
}
