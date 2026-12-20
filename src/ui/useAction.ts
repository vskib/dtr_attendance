import { useCallback, useRef, useState } from 'react'

export const GENERIC_ERROR = 'Something went wrong. Nothing was saved. Please try again.'

/** Runs one action at a time. A second call while one is running is ignored. */
export function useAction(onBusy?: (busy: boolean) => void) {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    onBusy?.(true)
    setError('')
    try {
      await fn()
    } catch {
      setError(GENERIC_ERROR)
    } finally {
      running.current = false
      setBusy(false)
      onBusy?.(false)
    }
  }, [onBusy])
  return { run, busy, error }
}

