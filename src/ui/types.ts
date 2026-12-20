import type { Person, PersonType, Slot, SpecialKind } from '../core/db'

export const SLOT_TEXT: Record<Slot, string> = {
  am_in: 'AM arrival',
  am_out: 'AM departure',
  pm_in: 'PM arrival',
  pm_out: 'PM departure',
}

export const SPECIAL_TEXT: Record<SpecialKind, string> = { holiday: 'Holiday', vacation: 'Vacation leave', sick: 'Sick leave', emergency: 'Emergency leave', leave: 'Leave', field: 'Official business' }

export const TYPES: { value: PersonType; label: string; color: string }[] = [
  { value: 'official', label: 'Official', color: '#b8331a' },
  { value: 'staff', label: 'Staff', color: '#1f4e8c' },
  { value: 'tanod', label: 'Tanod', color: '#2f6b3a' },
  { value: 'bhw', label: 'BHW', color: '#6b3fa0' },
  { value: 'other', label: 'Other', color: '#57534e' },
]
export const typeLabel = (t: PersonType) => TYPES.find((x) => x.value === t)?.label ?? t
export const typeColor = (t: PersonType) => TYPES.find((x) => x.value === t)?.color ?? '#57534e'

export interface IssuedCard { person: Person; token: string }

export type Screen =
  | { kind: 'list' }
  | { kind: 'attendance'; date?: string }
  | { kind: 'exceptions' }
  | { kind: 'reports' }
  | { kind: 'officers' }
  | { kind: 'approvals' }
  | { kind: 'backup' }
  | { kind: 'dtr' }
  | { kind: 'add' }
  | { kind: 'edit'; person: Person }
  | { kind: 'card'; person: Person; token: string; tempPin?: string }
  | { kind: 'batch'; cards: IssuedCard[] }
  | { kind: 'pin'; person: Person; tempPin: string }
