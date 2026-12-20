import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react'
import { CLOUD } from '../cloud/config'
import { authServer } from '../cloud/supabase'
import { setActor, type Actor } from '../core/actor'
import type { AppDb } from '../core/db'
import { signIn, type SignInResult } from '../core/session'
import { LockKeyhole, ArrowLeft, LogIn } from './icons'
import { Officer, type Block } from './Officer'
import { PasswordField } from './PasswordField'

const IDLE_MS = 10 * 60_000
const PROBLEMS: Record<Exclude<SignInResult['kind'], 'ok'>, string> = {
  wrong: 'Wrong email or password.',
  unconfirmed: 'This email is not confirmed yet. Confirm it in Supabase, under Authentication.',
  noRole: 'This account has no officer or approver role. Ask the approver.',
  setup: 'The database is not set up yet. Run supabase/migrations/0001_roles.sql and make the first approver.',
  needsInternet: 'Connect to the internet to sign in.',
}

/** Sign-in in front of the officer page. Leaving the page, or 10 minutes without use, signs out. */
export function OfficerGate({ db, blockRef, refusals }: { db: AppDb; blockRef: MutableRefObject<Block>; refusals: number }) {
  const [actor, setSignedIn] = useState<Actor | null>(null)
  const signOut = () => {
    setActor(null)
    setSignedIn(null)
    if (CLOUD) void authServer.signOut().catch(() => {})
  }

  useEffect(() => () => {
    setActor(null)
    if (CLOUD) void authServer.signOut().catch(() => {})
  }, [])

  useEffect(() => {
    if (!actor) return
    let last = Date.now()
    const used = () => void (last = Date.now())
    const events = ['keydown', 'pointerdown', 'pointermove'] as const
    for (const e of events) window.addEventListener(e, used)
    // a one-time card or PIN, or a running save, is never thrown away
    const timer = setInterval(() => {
      if (Date.now() - last >= IDLE_MS && !blockRef.current) signOut()
    }, 5_000)
    return () => {
      clearInterval(timer)
      for (const e of events) window.removeEventListener(e, used)
    }
  }, [actor, blockRef])

  if (!CLOUD) return <Officer db={db} blockRef={blockRef} refusals={refusals} actor={null} onSignOut={signOut} />
  if (actor) return <Officer db={db} blockRef={blockRef} refusals={refusals} actor={actor} onSignOut={signOut} />
  return (
    <SignIn
      db={db}
      onSignedIn={(a) => {
        setActor(a)
        setSignedIn(a)
      }}
    />
  )
}

function SignIn({ db, onSignedIn }: { db: AppDb; onSignedIn: (actor: Actor) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setProblem('')
    try {
      const result = await signIn(db, authServer, email, password, new Date())
      if (result.kind === 'ok') return onSignedIn(result.actor)
      setPassword('')
      setProblem(PROBLEMS[result.kind])
    } catch {
      setProblem('Something went wrong. Please try again.')
    }
    setBusy(false)
  }

  return (
    <section className="panel signin">
      <form onSubmit={submit} noValidate>
        <div className="signin-badge">
          <LockKeyhole size={30} />
        </div>
        <h1>Officer sign-in</h1>
        <p className="lead">For officers and approvers only.</p>
        <label>
          Email
          <input ref={first} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <PasswordField label="Password" autoComplete="current-password" value={password} onChange={setPassword} />
        {problem && <p role="alert" className="field-error">{problem}</p>}
        <button type="submit" className="btn primary" disabled={busy || !email || !password}><LogIn />{busy ? 'Signing in…' : 'Sign in'}</button>
        <a href="#/" className="btn link"><ArrowLeft />Back to station</a>
      </form>
    </section>
  )
}
