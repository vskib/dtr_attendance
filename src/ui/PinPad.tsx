import { useCallback, useEffect, useRef, useState } from 'react'
import { Delete } from './icons'
import { CANCEL, CLEAR, Say, type Words } from './words'

const IDLE_MS = 30_000
const PIN_LENGTH = 4
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

/**
 * Collects one 4-digit PIN at a time. The fourth digit submits it; input is ignored until `onSubmit` is done,
 * then the entry is empty again. 30 seconds without a key press counts as Cancel. Keep `onCancel` stable.
 */
export function PinPad(props: {
  title: Words // a constant, so focus moves only when the step changes
  name: string
  error: Words | null
  onSubmit: (pin: string) => Promise<void>
  onCancel: () => void
}) {
  const { title, name, error, onSubmit, onCancel } = props
  const heading = useRef<HTMLHeadingElement>(null)
  // The refs are read by the handlers, so a second tap before the next render sees the first one.
  const entry = useRef('')
  const busy = useRef(false)
  const [shown, setShown] = useState({ count: 0, busy: false, presses: 0 })
  const show = () => setShown((s) => ({ count: entry.current.length, busy: busy.current, presses: s.presses + 1 }))

  const submit = useRef(onSubmit)
  useEffect(() => {
    submit.current = onSubmit
  })

  const edit = useCallback((change: (digits: string) => string) => {
    if (busy.current) return
    entry.current = change(entry.current)
    if (entry.current.length < PIN_LENGTH) return show()
    const pin = entry.current
    busy.current = true
    show()
    void submit.current(pin).finally(() => {
      entry.current = ''
      busy.current = false
      show()
    })
  }, [])
  const cancel = useCallback(() => {
    if (!busy.current) onCancel()
  }, [onCancel])

  useEffect(() => heading.current?.focus(), [title])

  useEffect(() => {
    if (shown.busy) return
    const id = setTimeout(onCancel, IDLE_MS)
    return () => clearTimeout(id)
  }, [shown.busy, shown.presses, onCancel])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (/^[0-9]$/.test(e.key)) {
        if (!e.repeat) edit((d) => d + e.key)
      } else if (e.key === 'Backspace') {
        edit((d) => d.slice(0, -1))
      } else if (e.key === 'Escape') {
        cancel()
      } else if (e.key === 'Enter' && e.repeat) {
        e.preventDefault() // a held Enter would press the focused key again and again
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [edit, cancel])

  const digitKey = (digit: string) => (
    <button key={digit} type="button" className="btn key" aria-disabled={shown.busy} onClick={() => edit((d) => d + digit)}>
      {digit}
    </button>
  )

  return (
    <>
      <div className="pin-content">
        <p className="person">{name}</p>
        <h1 ref={heading} tabIndex={-1}>
          <Say w={title} />
        </h1>
        <div className={error ? 'dots problem' : 'dots'} role="img" aria-label={`${shown.count} of ${PIN_LENGTH} digits entered`}>
          {Array.from({ length: PIN_LENGTH }, (_, i) => (
            <i key={i} className={i < shown.count ? 'filled' : undefined} />
          ))}
        </div>
        <p role="status" className="pin-error">
          {error && <Say w={error} />}
        </p>
      </div>
      <div className="pad">
        {DIGITS.map(digitKey)}
        <button type="button" className="btn key action" aria-disabled={shown.busy || shown.count === 0} onClick={() => edit(() => '')}>
          <Delete />
          <Say w={CLEAR} />
        </button>
        {digitKey('0')}
        <button type="button" className="btn key action cancel" aria-disabled={shown.busy} onClick={cancel}>
          <Say w={CANCEL} />
        </button>
      </div>
    </>
  )
}
