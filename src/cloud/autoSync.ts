import type { AppDb } from '../core/db'
import { syncAll } from '../core/sync'
import { CLOUD } from './config'
import { upload } from './supabase'

let running: Promise<void> | null = null

/** One upload run at a time. Does nothing until this device has been signed in for backup. */
export function syncNow(db: AppDb): Promise<void> {
  return (running ??= (async () => {
    try {
      if (!CLOUD || !(await db.meta.get('sync:on'))?.value || !navigator.onLine) return
      await syncAll(db, upload)
      await db.meta.put({ key: 'sync:last', value: new Date().toISOString() })
      await db.meta.delete('sync:error')
    } catch (e) {
      await db.meta.put({ key: 'sync:error', value: e instanceof Error ? e.message : 'Upload failed.' })
    } finally {
      running = null
    }
  })())
}

/** In the background: now, every minute, and when the internet comes back. Clock-ins never wait for it. */
export function startSync(db: AppDb): void {
  if (!CLOUD) return
  const run = () => void syncNow(db).catch(() => {})
  run()
  setInterval(run, 60_000)
  window.addEventListener('online', run)
}
