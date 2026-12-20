import type { Person, PersonType } from '../core/db'

export const TYPES: { value: PersonType; label: string }[] = [
  { value: 'official', label: 'Official' },
  { value: 'staff', label: 'Staff' },
  { value: 'tanod', label: 'Tanod' },
  { value: 'bhw', label: 'BHW' },
  { value: 'other', label: 'Other' },
]
export const typeLabel = (t: PersonType) => TYPES.find((x) => x.value === t)?.label ?? t

export type Screen =
  | { kind: 'list' }
  | { kind: 'add' }
  | { kind: 'card'; person: Person; token: string; tempPin?: string }
  | { kind: 'pin'; person: Person; tempPin: string }
