import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { openDb } from '../core/db'
import { Header } from './Header'
import { Officer, type Block } from './Officer'
import './app.css'

const db = openDb()

/** Follows the address hash. While `block` is set, leaving #/officer is refused and `refusals` counts the attempts. */
function useRoute(block: MutableRefObject<Block>): { hash: string; refusals: number } {
  const [hash, setHash] = useState(() => window.location.hash)
  const [refusals, setRefusals] = useState(0)
  useEffect(() => {
    const onChange = () => {
      const next = window.location.hash
      if (block.current && next !== '#/officer') {
        window.history.replaceState(null, '', '#/officer')
        setRefusals((n) => n + 1)
        return
      }
      setHash(next)
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [block])
  return { hash, refusals }
}

export function App() {
  const block = useRef<Block>(null)
  const { hash, refusals } = useRoute(block)
  const officer = hash === '#/officer'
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
      {officer ? <Officer db={db} blockRef={block} refusals={refusals} /> : <Station />}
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
