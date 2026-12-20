import type { Role } from './db'

export interface Actor { id: string; name: string; email: string; roles: Role[] }

export const UNVERIFIED_OFFICER = 'officer (not signed in)' // used only when no Supabase project is set up

let current: Actor | null = null

/** Set by the officer page at sign-in and cleared at sign-out. */
export function setActor(actor: Actor | null): void {
  current = actor
}

export const getActor = (): Actor | null => current

/** How the audit log names whoever is acting. */
export const actorName = (): string => (current ? `${current.name} <${current.email}> ${current.id}` : UNVERIFIED_OFFICER)

/** With nobody signed in (test mode) everything is allowed; the officer page decides who gets that far. */
export function requireRole(role: Role): { id: string; name: string } {
  if (!current) return { id: '', name: UNVERIFIED_OFFICER }
  if (!current.roles.includes(role)) throw new Error(`only an ${role} can do this`)
  return { id: current.id, name: current.name }
}
