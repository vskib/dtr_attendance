import type { ReactNode } from 'react'
import type { ClockResult, Refusal } from '../core/attendance'
import type { Slot } from '../core/db'
import { formatLocalTime } from '../core/time'
import { Check, LockKeyhole, TriangleAlert } from './icons'

/** One full-panel message of the station. */
export type Notice = { icon: 'check' | 'lock' | 'alert'; text: ReactNode }

const SLOT_TEXT: Record<Slot, string> = {
  am_in: 'AM arrival',
  am_out: 'AM departure',
  pm_in: 'PM arrival',
  pm_out: 'PM departure',
}

export const NO_CAMERA: Notice = { icon: 'alert', text: 'Camera not available. Allow camera access, then try again.' }
export const NOT_RECORDED: Notice = { icon: 'alert', text: 'Not recorded. Please try again.' }

export const wrongPinText = (left: number) => `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`

export function noticeFor(result: Refusal | Extract<ClockResult, { kind: 'recorded' }>): Notice {
  switch (result.kind) {
    case 'recorded':
      return {
        icon: 'check',
        text: (
          <>
            {result.person.name}: <br />
            {SLOT_TEXT[result.slot]} <strong>{formatLocalTime(new Date(result.atUtc))}</strong>
          </>
        ),
      }
    case 'unknownCard':
      return { icon: 'alert', text: 'Card not recognized' }
    case 'revokedCard':
      return { icon: 'alert', text: 'This card is no longer active. See the DTR officer.' }
    case 'locked':
      return { icon: 'lock', text: 'Locked after 3 wrong PINs. See the DTR officer.' }
    case 'tooSoon':
      return { icon: 'alert', text: 'Already recorded. Wait 1 minute before scanning again.' }
    case 'dayFull':
      return { icon: 'alert', text: 'All 4 times for today are already recorded.' }
  }
}

const ICONS = { check: Check, lock: LockKeyhole, alert: TriangleAlert }

export function StationNotice({ notice }: { notice: Notice }) {
  const Icon = ICONS[notice.icon]
  return (
    <>
      <span className={notice.icon === 'check' ? 'notice-icon' : 'notice-icon problem'}>
        <Icon size={64} />
      </span>
      <h1>{notice.text}</h1>
    </>
  )
}
