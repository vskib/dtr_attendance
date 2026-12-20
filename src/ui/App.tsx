import { useEffect, useState } from 'react'
import { openDb } from '../core/db'
import { Header } from './Header'
import { Officer } from './Officer'
import './app.css'

const db = openDb()

function useRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

export function App() {
  const officer = useRoute() === '#/officer'
  return (
    <main>
      <Header
        tools={
          officer ? undefined : (
            <a href="#/officer" className="btn link">
              Officer
            </a>
          )
        }
      />
      {officer ? <Officer db={db} /> : <Station />}
    </main>
  )
}

// Placeholder: the real Station view is built in Task 6.
function Station() {
  return (
    <section className="panel station">
      <h1>Scan your card</h1>
    </section>
  )
}
