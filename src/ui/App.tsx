import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { startSync } from '../cloud/autoSync'
import { openDb } from '../core/db'
import { Header } from './Header'
import type { Block } from './Officer'
import { OfficerGate } from './OfficerGate'
import { PullToRefresh } from './PullToRefresh'
import { Station } from './Station'
import './app.css'

const db = openDb()
startSync(db)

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
  return (
    <main>
      <PullToRefresh block={block} />
      {hash === '#/officer' ? (
        <>
          <Header />
          <OfficerGate db={db} blockRef={block} refusals={refusals} />
        </>
      ) : (
        <Station db={db} />
      )}
    </main>
  )
}
