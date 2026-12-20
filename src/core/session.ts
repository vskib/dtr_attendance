import type { Actor } from './actor'
import type { AppDb, Role } from './db'
import { deriveHash, sameHash } from './pin'

export const OFFLINE_DAYS = 30
export const OFFLINE_TRIES = 5
const ITERATIONS = 600_000
const ONLINE_WAIT_MS = 8_000

export type ServerSignIn =
  | { kind: 'ok'; id: string; name: string; roles: Role[] }
  | { kind: 'wrong' }
  | { kind: 'unconfirmed' }
  | { kind: 'offline' }
  | { kind: 'setup' } // the database file has not been run
export interface AuthServer {
  signIn(email: string, password: string): Promise<ServerSignIn>
  signOut(): Promise<void>
}
export type SignInResult =
  | { kind: 'ok'; actor: Actor; offline: boolean }
  | { kind: 'wrong' }
  | { kind: 'unconfirmed' }
  | { kind: 'noRole' }
  | { kind: 'setup' }
  | { kind: 'needsInternet' } // never signed in here, too long ago, or too many wrong offline tries

/** Online first. A device that has signed in online before can also sign in without internet for a while. */
export async function signIn(db: AppDb, server: AuthServer, email: string, password: string, now: Date): Promise<SignInResult> {
  const key = email.trim().toLowerCase()
  const online = await Promise.race<ServerSignIn>([
    server.signIn(key, password).catch((): ServerSignIn => ({ kind: 'offline' })),
    new Promise((resolve) => setTimeout(() => resolve({ kind: 'offline' }), ONLINE_WAIT_MS)),
  ])
  if (online.kind === 'wrong' || online.kind === 'unconfirmed' || online.kind === 'setup') return online // never checked offline instead
  if (online.kind === 'ok') {
    if (online.roles.length === 0) {
      await db.accounts.delete(key)
      return { kind: 'noRole' }
    }
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    const hash = await deriveHash(password, salt, ITERATIONS)
    const { id, name, roles } = online
    await db.accounts.put({ email: key, id, name, roles, salt, hash, iterations: ITERATIONS, lastOnlineUtc: now.toISOString(), failures: 0 })
    return { kind: 'ok', actor: { id, name, email: key, roles }, offline: false }
  }

  const account = await db.accounts.get(key)
  const age = account ? now.getTime() - new Date(account.lastOnlineUtc).getTime() : 0
  if (!account || account.failures >= OFFLINE_TRIES || age > OFFLINE_DAYS * 86_400_000) return { kind: 'needsInternet' }
  if (!sameHash(account.hash, await deriveHash(password, account.salt, account.iterations))) {
    await db.accounts.where('email').equals(key).modify((a) => void (a.failures += 1))
    return { kind: 'wrong' }
  }
  await db.accounts.update(key, { failures: 0 })
  const { id, name, roles } = account
  return { kind: 'ok', actor: { id, name, email: key, roles }, offline: true }
}
