import { useEffect, useRef, useState } from 'react'

/** One dialog at a time. `close` gives the focus back to what opened it, or to `fallback` if that is gone. */
export function useDialog<D>(fallback: () => HTMLElement | null | undefined) {
  const [dialog, setDialog] = useState<D | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const restoreFocus = useRef(false)
  useEffect(() => {
    if (dialog || !restoreFocus.current) return
    restoreFocus.current = false
    const o = opener.current
    ;(o?.isConnected ? o : fallback())?.focus()
  }, [dialog]) // only when a dialog opens or closes

  const open = (d: D) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDialog(d)
  }
  const close = () => {
    restoreFocus.current = true
    setDialog(null)
  }
  /** Closes it where another screen follows, which takes the focus itself. */
  const leave = () => setDialog(null)
  return { dialog, open, close, leave }
}
