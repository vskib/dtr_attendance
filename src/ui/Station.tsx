import { useCallback, useEffect, useRef, useState } from 'react'
import { clockIn, identifyCard, type ClockResult } from '../core/attendance'
import type { AppDb, Person } from '../core/db'
import { CameraScanner } from './CameraScanner'
import { Clock, Header } from './Header'
import { PinPad } from './PinPad'
import { NO_CAMERA, NOT_RECORDED, noticeFor, StationNotice, type Notice } from './StationNotice'
import { BAD_PIN, PIN_TITLES, PINS_DIFFER, Say, SCAN, SCAN_HINT, TRY_AGAIN, wrongPin, type Words } from './words'

const NOTICE_MS = 4_000
const NEXT_STEP_MS = 300 // shows the fourth dot, and absorbs a double tap on the fourth digit

/** First use asks for three PINs: the temporary one, then the new one twice. */
type Step = { at: 'pin' } | { at: 'new'; pin: string } | { at: 'again'; pin: string; newPin: string }

/** The token and PINs are kept only here, so they are gone from memory as soon as the PIN screen closes. */
type Screen =
  | { kind: 'scan' }
  | { kind: 'pin'; token: string; person: Person; step: Step; error: Words | null }
  | { kind: 'notice'; notice: Notice }
  | { kind: 'noCamera' }
type PinScreen = Extract<Screen, { kind: 'pin' }>

function afterClockIn(screen: PinScreen, pin: string, isFirstPin: boolean, result: ClockResult): Screen {
  switch (result.kind) {
    case 'wrongPin':
      return { ...screen, step: { at: 'pin' }, error: wrongPin(result.attemptsLeft) }
    case 'mustChangePin':
      // After a new PIN was sent, this means an officer reset the PIN meanwhile: start over with the first PIN.
      return { ...screen, step: isFirstPin ? { at: 'new', pin } : { at: 'pin' }, error: null }
    case 'badNewPin':
      return { ...screen, step: { at: 'new', pin }, error: BAD_PIN }
    default:
      return { kind: 'notice', notice: noticeFor(result) }
  }
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => !document.hidden)
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

export function Station({ db }: { db: AppDb }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'scan' })
  const visible = usePageVisible()
  const panel = useRef<HTMLElement>(null)
  const tryAgain = useRef<HTMLButtonElement>(null)
  const cardInHand = useRef(false) // set at the first read; more reads are ignored until scanning resumes

  const scanAgain = useCallback(() => {
    cardInHand.current = false
    setScreen({ kind: 'scan' })
  }, [])
  const onCameraFail = useCallback(() => setScreen({ kind: 'noCamera' }), [])

  const onToken = useCallback(
    async (token: string) => {
      if (cardInHand.current) return
      cardInHand.current = true
      try {
        const result = await identifyCard(db, token, new Date())
        setScreen(
          result.kind === 'askPin'
            ? { kind: 'pin', token, person: result.person, step: { at: 'pin' }, error: null }
            : { kind: 'notice', notice: noticeFor(result) },
        )
      } catch {
        setScreen({ kind: 'notice', notice: NOT_RECORDED })
      }
    },
    [db],
  )

  async function submitPin(current: PinScreen, entered: string) {
    const { token, step } = current
    const pause = new Promise((resolve) => setTimeout(resolve, NEXT_STEP_MS))
    if (step.at === 'new' || (step.at === 'again' && entered !== step.newPin)) {
      await pause
      setScreen(
        step.at === 'new'
          ? { ...current, step: { at: 'again', pin: step.pin, newPin: entered }, error: null }
          : { ...current, step: { at: 'new', pin: step.pin }, error: PINS_DIFFER },
      )
      return
    }
    const pin = step.at === 'pin' ? entered : step.pin
    try {
      const result = await clockIn(db, step.at === 'pin' ? { token, pin } : { token, pin, newPin: entered }, () => new Date())
      await pause
      setScreen(afterClockIn(current, pin, step.at === 'pin', result))
    } catch {
      setScreen({ kind: 'notice', notice: NOT_RECORDED })
    }
  }

  useEffect(() => {
    if (screen.kind !== 'notice') return
    const id = setTimeout(scanAgain, NOTICE_MS)
    return () => clearTimeout(id)
  }, [screen, scanAgain])

  // PinPad focuses its own title. A notice is read out by the status region, so focus only moves to the panel.
  const firstScreen = useRef(true)
  useEffect(() => {
    if (firstScreen.current && screen.kind === 'scan') return
    firstScreen.current = false
    if (screen.kind === 'scan') panel.current?.querySelector('h1')?.focus()
    else if (screen.kind === 'noCamera') tryAgain.current?.focus()
    else if (screen.kind === 'notice') panel.current?.focus()
  }, [screen.kind])

  const notice = screen.kind === 'notice' ? screen.notice : screen.kind === 'noCamera' ? NO_CAMERA : null
  return (
    <section ref={panel} tabIndex={-1} className="lens">
      <Header
        tools={
          (screen.kind === 'scan' || screen.kind === 'noCamera') && (
            <a href="#/officer" className="btn officer-link">
              Officer
            </a>
          )
        }
      />
      <div className={screen.kind === 'pin' ? 'lens-body pinning' : 'lens-body'}>
        {screen.kind === 'scan' && <CameraScanner active={visible} onToken={onToken} onFail={onCameraFail} />}
        {screen.kind === 'pin' && (
          <div className="pin-card">
            <PinPad
              title={PIN_TITLES[screen.step.at]}
              name={screen.person.name}
              error={screen.error}
              onSubmit={(pin) => submitPin(screen, pin)}
              onCancel={scanAgain}
            />
          </div>
        )}
        {/* Hidden, not removed, while there is no message: the status region must stay in the page. */}
        <div className={notice ? 'say-panel' : 'say-panel away'}>
          {/* Always in the page, so screen readers announce each message put into it. */}
          <div role="status" className="notice-text">
            {notice && <StationNotice notice={notice} />}
          </div>
          {screen.kind === 'noCamera' && (
            <button ref={tryAgain} type="button" className="btn primary" onClick={scanAgain}>
              <Say w={TRY_AGAIN} />
            </button>
          )}
        </div>
        {screen.kind !== 'pin' && (
          <div className="clock-panel">
            {screen.kind === 'scan' && (
              <>
                <h1 tabIndex={-1}>
                  <Say w={SCAN} />
                </h1>
                <p>
                  <Say w={SCAN_HINT} />
                </p>
              </>
            )}
            <Clock />
          </div>
        )}
      </div>
    </section>
  )
}
