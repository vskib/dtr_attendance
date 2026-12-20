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

/** Minutes since Philippine midnight. */
export function localMinutes(d: Date): number {
  const p = phFields(d)
  return p.getUTCHours() * 60 + p.getUTCMinutes()
}

/** Day of the week for a 'YYYY-MM-DD' date: 0 = Sunday. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

/** '13:05' -> '1:05 PM' */
export function formatHHMM(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** The date that many days later, or earlier when negative. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function inWords(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric', ...options,
  })
}

/** '2027-01-04' -> 'January 4, 2027', whatever the time zone of the device */
export const dateInWords = (date: string) => inWords(date, {})

/** '2026-12-21' -> 'Monday, December 21, 2026' */
export const dateWithDay = (date: string) => inWords(date, { weekday: 'long' })
