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
