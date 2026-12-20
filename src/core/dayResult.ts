import { SLOTS, type Duty, type LogEntry, type Slot, type SpecialKind } from './db'
import type { DayDuty } from './schedule'
import { localMinutes, toLocalDate } from './time'

export const NOON = 12 * 60

/** '13:05' -> 785 */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** The times a day's scans fill, in order. */
export function daySlots(duty: Duty | null): readonly Slot[] {
  if (duty?.length !== 1) return SLOTS
  const [block] = duty
  if (toMinutes(block.end) <= NOON) return ['am_in', 'am_out']
  if (toMinutes(block.start) >= NOON) return ['pm_in', 'pm_out']
  return ['am_in', 'pm_out']
}

/** True once the last block of that day's duty has ended. */
export function dutyOver(duty: Duty, date: string, now: Date): boolean {
  const today = toLocalDate(now)
  return date < today || (date === today && localMinutes(now) >= toMinutes(duty[duty.length - 1].end))
}

export interface DayResult {
  /** special: a holiday, leave or field duty with no scans. notYet: no scans, and either the duty has not ended or the person was registered that day. */
  status: 'off' | 'notYet' | 'absent' | 'present' | 'special'
  lateMin: number
  earlyMin: number
  missing: Slot[] // once the day's duty is over
  offSchedule: boolean
  /** Two blocks, only the morning scans, and the departure came at or after the second block began: it ends the day. */
  dayEnded?: boolean
}

type Scan = Pick<LogEntry, 'slot' | 'atUtc'>

export function dayResult(i: { day: DayDuty; entries: Scan[]; date: string; registeredOn: string; now: Date; special: SpecialKind | null }): DayResult {
  const { day: { duty, regular, assigned }, special, entries, date, registeredOn, now } = i
  const result: DayResult = {
    status: 'present', lateMin: 0, earlyMin: 0, missing: [],
    offSchedule: (assigned && !regular) || (!duty && entries.length > 0),
  }
  // a special day is never absent, late, early or missing a scan
  if (special) return entries.length > 0 ? result : { ...result, status: 'special', offSchedule: false }
  if (!duty) return entries.length > 0 ? result : { ...result, status: 'off' }

  const over = dutyOver(duty, date, now)
  if (entries.length === 0) return { ...result, status: over && date > registeredOn ? 'absent' : 'notYet' }

  const slots = daySlots(duty)
  const filled = new Map<Slot, Scan>(entries.map((e) => [e.slot, e]))
  if (duty.length === 1 && over && entries.length > 1) {
    // The schedule may have been corrected after the scans, which then sit under other times.
    // Not before the duty ends: until then the person can still scan the empty time.
    const [arrival, departure] = slots
    const byTime = [...entries].sort((a, b) => a.atUtc.localeCompare(b.atUtc))
    const first = byTime[0]
    const last = byTime[byTime.length - 1]
    if (!filled.has(arrival) && first !== filled.get(departure)) filled.set(arrival, first)
    // a scan before the duty began is not a departure from it
    const inDuty = localMinutes(new Date(last.atUtc)) > toMinutes(duty[0].start)
    if (!filled.has(departure) && last !== filled.get(arrival) && inDuty) filled.set(departure, last)
  }

  duty.forEach((block, n) => {
    const arrival = filled.get(slots[n * 2])
    const departure = filled.get(slots[n * 2 + 1])
    if (arrival) result.lateMin += Math.max(0, localMinutes(new Date(arrival.atUtc)) - toMinutes(block.start))
    if (departure) result.earlyMin += Math.max(0, toMinutes(block.end) - localMinutes(new Date(departure.atUtc)))
  })
  const out = filled.get('am_out')
  if (duty.length === 2 && filled.has('am_in') && out && !filled.has('pm_in') && !filled.has('pm_out')) {
    const left = localMinutes(new Date(out.atUtc))
    if (left >= toMinutes(duty[1].start)) {
      result.dayEnded = true
      result.earlyMin = Math.max(0, toMinutes(duty[1].end) - left)
    }
  }
  if (over) result.missing = slots.filter((s) => !filled.has(s))
  return result
}
