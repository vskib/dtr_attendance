import type { AppDb, PersonType } from './db'
import { UNVERIFIED_OFFICER } from './people'

export const ALL_TYPES: PersonType[] = ['official', 'staff', 'tanod', 'bhw', 'other']

/** The types that get DTRs. All of them until the officer changes it. */
export async function getDtrTypes(db: AppDb): Promise<PersonType[]> {
  const value = (await db.meta.get('dtrTypes'))?.value
  return Array.isArray(value) ? ALL_TYPES.filter((t) => value.includes(t)) : ALL_TYPES
}

export async function setDtrTypes(db: AppDb, types: PersonType[]): Promise<void> {
  await db.meta.put({ key: 'dtrTypes', value: ALL_TYPES.filter((t) => types.includes(t)) })
}

/** One audit row per person; the reason is the month. */
export async function logDtrPrinted(db: AppDb, personIds: string[], month: string, now: Date): Promise<void> {
  const atUtc = now.toISOString()
  await db.transaction('rw', db.audit, async () => {
    for (const personId of personIds) {
      await db.audit.add({ atUtc, actor: UNVERIFIED_OFFICER, action: 'dtr_printed', personId, reason: month })
    }
  })
}
