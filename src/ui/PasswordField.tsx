import { useId, useState } from 'react'
import { Eye, EyeOff } from './icons'

/** A password box with a button that shows what was typed. */
export function PasswordField({ label, value, autoComplete, onChange }: { label: string; value: string; autoComplete: string; onChange: (value: string) => void }) {
  const id = useId()
  const [shown, setShown] = useState(false)
  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <input id={id} type={shown ? 'text' : 'password'} autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" aria-label="Show password" aria-pressed={shown} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  )
}
