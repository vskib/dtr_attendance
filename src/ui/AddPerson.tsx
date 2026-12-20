import { useRef, useState, type FormEvent } from 'react'
import type { AppDb, PersonType } from '../core/db'
import { registerPerson } from '../core/people'
import { useAction } from './useAction'
import { TYPES, type Screen } from './types'

export function AddPerson({ db, onCancel, onRegistered, onBusy }: { db: AppDb; onCancel: () => void; onRegistered: (s: Screen) => void; onBusy: (busy: boolean) => void }) {
  const [name, setName] = useState('')
  const [position, setPosition] = useState('')
  const [personType, setPersonType] = useState<PersonType>('official')
  const [errors, setErrors] = useState({ name: false, position: false })
  const nameRef = useRef<HTMLInputElement>(null)
  const positionRef = useRef<HTMLInputElement>(null)
  const { run, busy, error } = useAction(onBusy)

  function submit(e: FormEvent) {
    e.preventDefault()
    const next = { name: !name.trim(), position: !position.trim() }
    setErrors(next)
    if (next.name) return nameRef.current?.focus()
    if (next.position) return positionRef.current?.focus()
    void run(async () => {
      const r = await registerPerson(db, { name, position, personType }, new Date())
      onRegistered({ kind: 'card', person: r.person, token: r.token, tempPin: r.tempPin })
    })
  }

  return (
    <section className="panel admin">
      <form onSubmit={submit} noValidate>
        <h1 className="page-title">Add person</h1>
        <label>
          Name
          <input
            ref={nameRef}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={errors.name}
            aria-describedby={errors.name ? 'name-error' : undefined}
          />
        </label>
        {errors.name && (
          <p id="name-error" role="alert" className="field-error">
            Enter a name.
          </p>
        )}
        <label>
          Position
          <input
            ref={positionRef}
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            aria-invalid={errors.position}
            aria-describedby={errors.position ? 'position-error' : undefined}
          />
        </label>
        {errors.position && (
          <p id="position-error" role="alert" className="field-error">
            Enter a position.
          </p>
        )}
        <label>
          Type
          <select value={personType} onChange={(e) => setPersonType(e.target.value as PersonType)}>
            {TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            Register
          </button>
        </div>
      </form>
    </section>
  )
}

