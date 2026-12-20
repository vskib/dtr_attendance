import { useEffect, useState, type MutableRefObject } from 'react'
import { RefreshCw } from './icons'
import type { Block } from './Officer'

const TRIGGER = 90 // pixels of pull, after the resistance

/** True if nothing between the touched element and the page is scrolled down. */
function atTop(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) if (el.scrollTop > 0) return false
  return true
}

/** Pull down from the top to reload. Off while a reload would lose something: a dialog, a PIN, a card or a form. */
export function PullToRefresh({ block }: { block: MutableRefObject<Block> }) {
  const [pull, setPull] = useState(0)
  useEffect(() => {
    let start: number | null = null
    let distance = 0
    const set = (value: number) => setPull((distance = value))
    const begin = (e: TouchEvent) => {
      const busy = block.current || document.querySelector('dialog[open], .pin-content, .admin form')
      start = e.touches.length === 1 && !busy && atTop(e.target) ? e.touches[0].clientY : null
    }
    const move = (e: TouchEvent) => {
      if (start === null) return
      set(Math.max(0, Math.min((e.touches[0].clientY - start) / 2, TRIGGER + 30)))
    }
    const end = () => {
      if (start !== null && distance >= TRIGGER) window.location.reload()
      start = null
      set(0)
    }
    const cancel = () => {
      start = null
      set(0)
    }
    window.addEventListener('touchstart', begin, { passive: true })
    window.addEventListener('touchmove', move, { passive: true })
    window.addEventListener('touchend', end)
    window.addEventListener('touchcancel', cancel)
    return () => {
      window.removeEventListener('touchstart', begin)
      window.removeEventListener('touchmove', move)
      window.removeEventListener('touchend', end)
      window.removeEventListener('touchcancel', cancel)
    }
  }, [block])

  if (pull < 8) return null
  const ready = pull >= TRIGGER
  return (
    <div className="pull no-print" role="status" aria-label={ready ? 'Release to refresh' : 'Pull to refresh'} style={{ transform: `translate(-50%, ${pull}px)` }}>
      {/* the arrow turns with the pull, and turns green when letting go will refresh */}
      <span className={ready ? 'ready-to-go' : undefined} style={{ transform: `rotate(${pull * 3}deg)` }}>
        <RefreshCw />
      </span>
    </div>
  )
}
