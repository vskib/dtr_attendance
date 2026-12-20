const PH_OFFSET_MS = 8 * 60 * 60 * 1000

function phFields(d: Date): Date {
  return new Date(d.getTime() + PH_OFFSET_MS)
}

/** Philippine calendar date, e.g. '2026-12-21'. Ignores the device time zone. */
export function toLocalDate(d: Date): string {
  return phFields(d).toISOString().slice(0, 10)
}

/** Philippine clock time, e.g. '8:03 AM'. Ignores the device time zone. */
export function formatLocalTime(d: Date): string {
  const p = phFields(d)
  const h = p.getUTCHours()
  const m = String(p.getUTCMinutes()).padStart(2, '0')
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`
}
