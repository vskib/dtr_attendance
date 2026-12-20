import type { ReactNode } from 'react'
import type { ClockResult, Refusal } from '../core/attendance'
import { formatLocalTime } from '../core/time'
import { Check, LockKeyhole, TriangleAlert } from './icons'
import { SLOT_TEXT } from './types'

/** One full-panel message of the station. */
export type Notice = { icon: 'check' | 'lock' | 'alert'; text: ReactNode; extra?: string; record?: { line: string; time: string; meridiem: string } }

export const NO_CAMERA: Notice = { icon: 'alert', text: 'Camera not available. Allow camera access, then try again.' }
export const NOT_RECORDED: Notice = { icon: 'alert', text: 'Not recorded. Please try again.' }

export const wrongPinText = (left: number) => `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`

export function noticeFor(result: Refusal | Extract<ClockResult, { kind: 'recorded' }>): Notice {
  switch (result.kind) {
    case 'recorded': {
      const [time, meridiem] = formatLocalTime(new Date(result.atUtc)).split(' ')
      return {
        icon: 'check',
        text: result.person.name,
        record: { line: `${SLOT_TEXT[result.slot]} recorded`, time, meridiem },
        extra: result.onSchedule ? undefined : 'Not on your schedule today.',
      }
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
      return { icon: 'alert', text: 'All times for today are already recorded.' }
  }
}

const ICONS = { check: Check, lock: LockKeyhole, alert: TriangleAlert }

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

export function StationNotice({ notice }: { notice: Notice }) {
  const Icon = ICONS[notice.icon]
  const { record } = notice
  return (
    <>
      <span className={notice.icon === 'check' ? 'notice-icon' : 'notice-icon problem'} aria-hidden="true">
        {record && typeof notice.text === 'string' ? initials(notice.text) : <Icon size={44} />}
      </span>
      <div className="notice-words">
        <h1>{notice.text}</h1>
        {record && <p>{record.line}</p>}
        {notice.extra && <p className="extra">{notice.extra}</p>}
      </div>
      {record && (
        <p className="when">
          <strong>{record.time}</strong> {record.meridiem}
        </p>
      )}
      {record && <span className="countdown" aria-hidden="true" />}
    </>
  )
}
