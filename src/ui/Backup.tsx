import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { syncNow } from '../cloud/autoSync'
import { CLOUD } from '../cloud/config'
import { signInStation, signOutStation } from '../cloud/supabase'
import { exportBackup, isEmptyDevice, restoreBackup, RestoreProblem } from '../core/backup'
import type { AppDb, Person } from '../core/db'
import { syncState, type SyncState } from '../core/sync'
import { formatLocalTime, toLocalDate } from '../core/time'
import { PasswordField } from './PasswordField'
import { useAction } from './useAction'
import { DatabaseBackup, Download, Upload } from './icons'

type Issued = { person: Person; tempPin: string }[]

/** The automatic copy on the server, and the backup file. */
export function Backup({ db, onBusy, onSecret }: { db: AppDb; onBusy: (busy: boolean) => void; onSecret: (shown: boolean) => void }) {
  const [state, setState] = useState<SyncState | null>(null)
  const [empty, setEmpty] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState('')
  const [issued, setIssued] = useState<Issued | null>(null)
  const { run, busy, error } = useAction(onBusy)

  const load = useCallback(async () => {
    setState(await syncState(db))
    setEmpty(await isEmptyDevice(db))
  }, [db])
  useEffect(() => void load(), [load])

  function turnOn(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      setProblem('')
      try {
        await signInStation(email.trim(), password)
      } catch (err) {
        return setProblem(err instanceof Error ? err.message : 'Something went wrong.')
      }
      setPassword('')
      await db.meta.put({ key: 'sync:on', value: true })
      await syncNow(db)
      await load()
    })
  }

  const turnOff = () =>
    run(async () => {
      await db.meta.delete('sync:on')
      await signOutStation()
      await load()
    })

  const download = () =>
    run(async () => {
      const now = new Date()
      const url = URL.createObjectURL(new Blob([await exportBackup(db, now)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `barangay-backup-${toLocalDate(now)}.json`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    })

  const restore = (file: File) =>
    run(async () => {
      setProblem('')
      try {
        const people = await restoreBackup(db, await file.text(), new Date())
        setIssued(people)
        onSecret(true)
      } catch (e) {
        if (!(e instanceof RestoreProblem)) throw e
        setProblem(e.message)
      }
      await load()
    })

  if (issued) {
    return (
      <section className="panel admin">
        <h1 tabIndex={-1} className="page-title">Restored</h1>
        <p className="notice">Write these temporary PINs down now. They cannot be shown again. Each person chooses a new PIN at first use.</p>
        <ul className="day-list">
          {issued.map(({ person, tempPin }) => (
            <li key={person.id}>
              <div className="who">
                <h3>{person.name}</h3>
                <p>{person.position}</p>
              </div>
              <strong>{tempPin}</strong>
            </li>
          ))}
        </ul>
        <div className="actions">
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setIssued(null)
              onSecret(false)
            }}
          >
            Done
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="panel admin">
      <h1 tabIndex={-1} className="page-title"><DatabaseBackup size={30} />Backup</h1>

      <h2 className="group-title">Copy on the server</h2>
      {!CLOUD && <p className="hint">No Supabase project is set up, so there is no server copy.</p>}
      {CLOUD && state?.on && (
        <>
          <p>
            {state.pending === 0 ? 'Everything has been uploaded.' : `${state.pending} records are waiting to be uploaded.`}
            {state.lastUtc && ` Last upload: ${toLocalDate(new Date(state.lastUtc))} ${formatLocalTime(new Date(state.lastUtc))}.`}
          </p>
          {state.error && <p role="alert" className="field-error">{state.error}</p>}
          <div className="actions">
            <button type="button" className="btn primary" disabled={busy} onClick={() => void run(async () => { await syncNow(db); await load() })}>
              <Upload />
              Upload now
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void turnOff()}>Stop uploading</button>
          </div>
        </>
      )}
      {CLOUD && state && !state.on && (
        <form onSubmit={turnOn} noValidate>
          <p className="hint">Sign this device in once with the station account. It can only add records.</p>
          <label>
            Station email
            <input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <PasswordField label="Station password" autoComplete="off" value={password} onChange={setPassword} />
          <div className="actions">
            <button type="submit" className="btn primary" disabled={busy || !email || !password}><Upload />Start uploading</button>
          </div>
        </form>
      )}

      <h2 className="group-title">Backup file</h2>
      <p className="hint">The file has names, attendance and card codes, but no PINs. Keep it somewhere safe.</p>
      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={() => void download()}><Download />Save backup file</button>
      </div>
      {empty && (
        <label>
          Restore from a backup file
          <input
            type="file"
            accept="application/json,.json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void restore(file)
            }}
          />
        </label>
      )}
      {problem && <p role="alert" className="field-error">{problem}</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
    </section>
  )
}
