// The only file that talks to Supabase. The library is loaded on first use, so the station never waits for it.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Role } from '../core/db'
import type { AuthServer } from '../core/session'
import { SUPABASE_KEY, SUPABASE_URL } from './config'

async function makeClient(storageKey: string, persistSession: boolean): Promise<SupabaseClient> {
  const { createClient } = await import('@supabase/supabase-js')
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { storageKey, persistSession, autoRefreshToken: true, detectSessionInUrl: false },
  })
}

let officer: Promise<SupabaseClient> | null = null
let station: Promise<SupabaseClient> | null = null
/** The officer's session lives in memory only, so it is gone when the page closes. */
export const officerClient = () => (officer ??= makeClient('officer-auth', false))
/** The station account stays signed in on this device. It can only add records. */
export const stationClient = () => (station ??= makeClient('station-auth', true))

const unreachable = (status: number | undefined) => !status || status === 429 || status >= 500

export const authServer: AuthServer = {
  async signIn(email, password) {
    const client = await officerClient()
    const { data, error } = await client.auth.signInWithPassword({ email, password })
    if (error?.code === 'email_not_confirmed') return { kind: 'unconfirmed' }
    if (error) return unreachable(error.status) ? { kind: 'offline' } : { kind: 'wrong' }
    const roles = await client.rpc('my_roles')
    if (roles.error) return roles.error.code === 'PGRST202' ? { kind: 'setup' } : { kind: 'offline' }
    const rows = (roles.data ?? []) as { role: Role; full_name: string }[]
    return { kind: 'ok', id: data.user.id, name: rows[0]?.full_name ?? email, roles: rows.map((r) => r.role) }
  },
  async signOut() {
    await (await officerClient()).auth.signOut({ scope: 'local' })
  },
}

export interface Officer { user_id: string; email: string; full_name: string }

/** Messages from the database are written to be shown. Anything else gets a general one. */
function explain(error: { code?: string; message: string }): Error {
  if (error.code === 'P0001' || error.code === '42501') return new Error(error.message)
  return new Error('This needs internet. Connect, then sign out and in again.')
}

export async function listOfficers(): Promise<Officer[]> {
  const { data, error } = await (await officerClient()).rpc('list_officers')
  if (error) throw explain(error)
  return (data ?? []) as Officer[]
}

export async function setOfficer(email: string, fullName: string, active: boolean): Promise<void> {
  const { error } = await (await officerClient()).rpc('set_officer', { target_email: email, full_name: fullName, active })
  if (error) throw explain(error)
}

export async function upload(batch: { id: string; kind: string; body: unknown }[]): Promise<void> {
  const client = await stationClient()
  const { error } = await client.rpc('upload_records', { batch })
  if (!error) return
  if (error.code === 'P0001') throw new Error(`The server refused the records: ${error.message}`)
  if (error.code === '42501') throw new Error('This account may not upload. Run supabase/queries/make_station.sql for it.')
  if (error.code === '23505') throw new Error('The server already has different records in the same place. Ask whoever set up the server to look at it.')
  if (error.code === 'PGRST202') throw new Error('Run supabase/migrations/0002_sync.sql first.')
  throw new Error('Could not reach the server. It will try again.')
}

/** Signs the device in for backup. It is kept only if the account is allowed to upload. */
export async function signInStation(email: string, password: string): Promise<void> {
  const client = await stationClient()
  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw new Error(unreachable(error.status) ? 'Could not reach the server.' : 'Wrong email or password.')
  try {
    await upload([])
  } catch (e) {
    await client.auth.signOut({ scope: 'local' })
    throw e
  }
}

export async function signOutStation(): Promise<void> {
  await (await stationClient()).auth.signOut({ scope: 'local' })
}

/** Every record on the server, for restoring. The signed-in officer must be online. */
export async function downloadRecords(): Promise<{ n: number; kind: string; body: Record<string, unknown> }[]> {
  const client = await officerClient()
  const all: { n: number; kind: string; body: Record<string, unknown> }[] = []
  for (let after = 0; ; ) {
    const { data, error } = await client.rpc('download_records', { after, max_rows: 500 })
    if (error) {
      if (error.code === 'PGRST202') throw new Error('Run supabase/migrations/0003_restore.sql first.')
      throw explain(error)
    }
    const rows = data as { n: number; kind: string; body: Record<string, unknown> }[]
    if (rows.length === 0) return all
    all.push(...rows)
    after = rows[rows.length - 1].n
  }
}
