import type { ChainResult } from '../core/chain'

/** The plain sentence shown after Check records. */
export function describeCheck(result: ChainResult): string {
  if (!result.ok) return `Problem found at record ${result.seq}`
  return result.count === 1 ? '1 record is intact' : `All ${result.count} records are intact`
}
