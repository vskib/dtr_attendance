import type { ClockResult, Refusal } from '../core/attendance'
import { formatLocalTime } from '../core/time'
import { Check, LockKeyhole, TriangleAlert } from './icons'
import { ALREADY, CAMERA_MISSING, DAY_FULL, LOCKED, NOT_SAVED, OFF_SCHEDULE, OLD_CARD, RECORDED, Say, THANKS, UNKNOWN_CARD, WAIT, type Words } from './words'

/** One full-panel message of the station. `wait` is amber: nothing is wrong. */
export interface Notice {
  icon: 'check' | 'lock' | 'alert'
  title: Words
  detail?: Words
  extra?: Words
  wait?: boolean
  record?: { name: string; time: string; meridiem: string }
}

export const NO_CAMERA: Notice = { icon: 'alert', title: CAMERA_MISSING }
export const NOT_RECORDED: Notice = { icon: 'alert', title: NOT_SAVED }

export function noticeFor(result: Refusal | Extract<ClockResult, { kind: 'recorded' }>): Notice {
  switch (result.kind) {
    case 'recorded': {
      const [time, meridiem] = formatLocalTime(new Date(result.atUtc)).split(' ')
      return {
        icon: 'check',
        title: THANKS,
        detail: RECORDED[result.slot],
        record: { name: result.person.name, time, meridiem },
        extra: result.onSchedule ? undefined : OFF_SCHEDULE,
      }
    }
    case 'unknownCard':
      return { icon: 'alert', title: UNKNOWN_CARD }
    case 'revokedCard':
      return { icon: 'alert', title: OLD_CARD }
    case 'locked':
      return { icon: 'lock', title: LOCKED }
    case 'tooSoon':
      return { icon: 'alert', title: ALREADY, detail: WAIT, wait: true }
    case 'dayFull':
      return { icon: 'alert', title: DAY_FULL, wait: true }
  }
}

const ICONS = { check: Check, lock: LockKeyhole, alert: TriangleAlert }

export function StationNotice({ notice }: { notice: Notice }) {
  const Icon = ICONS[notice.icon]
  const { record } = notice
  return (
    <>
      <span className={notice.wait ? 'notice-icon wait' : notice.icon === 'check' ? 'notice-icon' : 'notice-icon problem'} aria-hidden="true">
        <Icon size={80} />
      </span>
      <h1>
        <Say w={notice.title} />
      </h1>
      {record && <p className="who-name">{record.name}</p>}
      {notice.detail && (
        <p>
          <Say w={notice.detail} />
        </p>
      )}
      {record && (
        <p className="when">
          {record.time} {record.meridiem}
        </p>
      )}
      {notice.extra && (
        <p className="extra">
          <Say w={notice.extra} />
        </p>
      )}
      {record && <span className="countdown" aria-hidden="true" />}
    </>
  )
}
