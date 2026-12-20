import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { listOfficers, setOfficer, type Officer } from '../cloud/supabase'
import { UserCog } from './icons'

/** The approver gives or removes the officer role. Accounts themselves are made in the Supabase dashboard. */
export function Officers() {
  const [officers, setOfficers] = useState<Officer[] | null>(null)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const act = useCallback(async (change?: () => Promise<void>) => {
    setBusy(true)
    setProblem('')
    try {
      await change?.()
      setOfficers(await listOfficers())
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong.')
    }
    setBusy(false)
  }, [])
  useEffect(() => void act(), [act])

  function add(e: FormEvent) {
    e.preventDefault()
    void act(async () => {
      await setOfficer(email, name, true)
      setEmail('')
      setName('')
    })
  }

  return (
    <section className="panel admin">
      <h1 tabIndex={-1} className="page-title"><UserCog size={30} />Officers</h1>
      <p className="hint">This needs internet. Make the account in Supabase first, then add its email here.</p>
      <ul className="day-list">
        {officers?.map((o) => (
          <li key={o.user_id}>
            <div className="who">
              <h3>{o.full_name}</h3>
              <p>{o.email}</p>
            </div>
            <div className="actions">
              <button type="button" className="btn danger" disabled={busy} onClick={() => void act(() => setOfficer(o.email, o.full_name, false))}>
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>
      {officers?.length === 0 && <p className="empty">No officers yet.</p>}
      <form onSubmit={add} noValidate>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Full name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="actions">
          <button type="submit" className="btn primary" disabled={busy || !email.trim() || !name.trim()}>Add officer</button>
        </div>
      </form>
      {problem && <p role="alert" className="field-error">{problem}</p>}
    </section>
  )
}
