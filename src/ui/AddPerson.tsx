import { useRef, useState, type FormEvent } from 'react'
import type { AppDb, Person, PersonType } from '../core/db'
import { editPerson, registerPerson } from '../core/people'
import { useAction } from './useAction'
import { TYPES, type Screen } from './types'

/** Registers a new person, or changes the details of `person`. */
export function AddPerson({ db, person, onCancel, onRegistered, onBusy }: { db: AppDb; person?: Person; onCancel: () => void; onRegistered: (s: Screen) => void; onBusy: (busy: boolean) => void }) {
  const [name, setName] = useState(person?.name ?? '')
  const [position, setPosition] = useState(person?.position ?? '')
  const [personType, setPersonType] = useState<PersonType>(person?.personType ?? 'official')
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
      if (person) {
        await editPerson(db, person.id, { name, position, personType }, new Date())
        return onRegistered({ kind: 'list' })
      }
      const r = await registerPerson(db, { name, position, personType }, new Date())
      onRegistered({ kind: 'card', person: r.person, token: r.token, tempPin: r.tempPin })
    })
  }

  return (
    <section className="panel admin">
      <form onSubmit={submit} noValidate>
        <h1 className="page-title">{person ? 'Edit person' : 'Add person'}</h1>
        {person && <p className="hint">A printed card keeps the old name. Use New card to print the change.</p>}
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
            {person ? 'Save' : 'Register'}
          </button>
        </div>
      </form>
    </section>
  )
}

