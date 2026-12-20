import type { AppDb, Credential } from './db'

export const PIN_ITERATIONS = 600_000 // stored per credential, so it can change after phase 5 measurement
const MAX_ATTEMPTS = 3

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin)
}

/** Four digits, drawn without modulo bias: values past the last whole multiple of 10000 are redrawn. */
export function randomTempPin(): string {
  const limit = Math.floor(0x1_0000_0000 / 10_000) * 10_000
  const buf = new Uint32Array(1)
  do crypto.getRandomValues(buf); while (buf[0] >= limit)
  return String(buf[0] % 10_000).padStart(4, '0')
}

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

export async function deriveHash(pin: string, saltHex: string, iterations: number): Promise<string> {
  const salt = Uint8Array.from(saltHex.match(/../g) ?? [], (h) => parseInt(h, 16))
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256)
  return toHex(new Uint8Array(bits))
}

/** Compares over the full length, with no early exit at the first difference. */
export function sameHash(a: string, b: string): boolean {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

export async function makeCredential(personId: string, pin: string, mustChange: boolean): Promise<Credential> {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)))
  return {
    personId, salt, hash: await deriveHash(pin, salt, PIN_ITERATIONS), iterations: PIN_ITERATIONS,
    mustChange, failedAttempts: 0, lockedAtUtc: null,
    ...(mustChange && { tempPin: pin }),
  }
}

export type PinResult = { kind: 'ok'; mustChange: boolean; credentialHash: string } | { kind: 'wrong'; attemptsLeft: number } | { kind: 'locked' }

export async function checkPin(db: AppDb, personId: string, pin: string, now: Date): Promise<PinResult> {
  for (;;) {
    const seen = await db.credentials.get(personId)
    if (!seen) throw new Error('unknown person')
    if (seen.lockedAtUtc) return { kind: 'locked' }
    const derived = await deriveHash(pin, seen.salt, seen.iterations)

    const result = await db.transaction('rw', db.credentials, db.audit, async (): Promise<PinResult | null> => {
      const cur = await db.credentials.get(personId)
      if (!cur) throw new Error('unknown person')
      if (cur.lockedAtUtc) return { kind: 'locked' }
      if (cur.hash !== seen.hash) return null // changed while we were deriving: start over
      if (sameHash(derived, cur.hash)) {
        if (cur.failedAttempts !== 0) await db.credentials.update(personId, { failedAttempts: 0 })
        return { kind: 'ok', mustChange: cur.mustChange, credentialHash: cur.hash }
      }
      const failedAttempts = cur.failedAttempts + 1
      if (failedAttempts < MAX_ATTEMPTS) {
        await db.credentials.update(personId, { failedAttempts })
        return { kind: 'wrong', attemptsLeft: MAX_ATTEMPTS - failedAttempts }
      }
      const atUtc = now.toISOString()
      await db.credentials.update(personId, { failedAttempts, lockedAtUtc: atUtc })
      await db.audit.add({ atUtc, actor: 'system', action: 'locked_out', personId, reason: '3 wrong PINs' })
      return { kind: 'locked' }
    })
    if (result) return result
  }
}

export type ChangePinResult = { kind: 'changed' } | { kind: 'locked' } | { kind: 'revokedCard' } | { kind: 'stale' }

/**
 * `verified` is what checkPin and the card lookup established. Nothing is written unless the card is still
 * valid, the person is not locked and the credential is still the one that was verified.
 */
export async function changePin(
  db: AppDb,
  personId: string,
  newPin: string,
  now: Date,
  verified: { credentialHash: string; cardId: string },
): Promise<ChangePinResult> {
  if (!isValidPin(newPin)) throw new Error('PIN must be 4 digits')
  const credential = await makeCredential(personId, newPin, false)
  return db.transaction('rw', db.credentials, db.cards, db.audit, async (): Promise<ChangePinResult> => {
    const cur = await db.credentials.get(personId)
    if (!cur) throw new Error('unknown person')
    const card = await db.cards.get(verified.cardId)
    if (!card || card.revokedAtUtc !== null) return { kind: 'revokedCard' }
    if (cur.lockedAtUtc) return { kind: 'locked' }
    if (cur.hash !== verified.credentialHash) return { kind: 'stale' }
    await db.credentials.put(credential)
    await db.audit.add({ atUtc: now.toISOString(), actor: 'employee', action: 'pin_changed', personId, reason: 'first use' })
    return { kind: 'changed' }
  })
}
