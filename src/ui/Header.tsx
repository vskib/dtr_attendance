import { useEffect, useState, type ReactNode } from 'react'
import { formatLocalTime, toLocalDate } from '../core/time'
import { Logo } from './icons'

function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

function longDate(now: Date): string {
  const d = new Date(`${toLocalDate(now)}T00:00:00Z`)
  const opts = { timeZone: 'UTC' } as const
  return d.toLocaleDateString('en-US', { ...opts, weekday: 'long', month: 'long', day: 'numeric' })
}

/** The big Philippine-time clock and date. */
export function Clock() {
  const now = useNow()
  const [time, meridiem] = formatLocalTime(now).split(' ')
  return (
    <div className="clock">
      <strong data-testid="clock">
        {time} <span>{meridiem}</span>
      </strong>
      <div data-testid="date">{longDate(now)}</div>
    </div>
  )
}

/** App name on the left, `tools` on the right. */
export function Header({ tools }: { tools?: ReactNode }) {
  return (
    <header>
      <div className="brand">
        <span>
          <Logo />
        </span>
        Tala Banga
      </div>
      {tools}
    </header>
  )
}
