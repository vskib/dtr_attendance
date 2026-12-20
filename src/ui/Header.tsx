import { useEffect, useState, type ReactNode } from 'react'
import { formatLocalTime, toLocalDate } from '../core/time'
import { Landmark } from './icons'

function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

function longDate(now: Date): { weekday: string; rest: string } {
  const d = new Date(`${toLocalDate(now)}T00:00:00Z`)
  const opts = { timeZone: 'UTC' } as const
  return {
    weekday: d.toLocaleDateString('en-US', { ...opts, weekday: 'long' }),
    rest: d.toLocaleDateString('en-US', { ...opts, month: 'long', day: 'numeric', year: 'numeric' }),
  }
}

/** App name on the left, Philippine-time clock and date on the right. `tools` sit beside the clock. */
export function Header({ tools }: { tools?: ReactNode }) {
  const now = useNow()
  const [time, meridiem] = formatLocalTime(now).split(' ')
  const { weekday, rest } = longDate(now)
  return (
    <header>
      <div className="brand">
        <span>
          <Landmark />
        </span>
        Barangay Attendance
      </div>
      <div className="header-tools">
        {tools}
        <div className="clock">
          <strong data-testid="clock">
            {time} <span>{meridiem}</span>
          </strong>
          <div data-testid="date">
            {weekday}
            <br />
            {rest}
          </div>
        </div>
      </div>
    </header>
  )
}
