import { useEffect, useState, type ReactNode } from 'react'
import type { Person } from '../core/db'
import { IdCard, makeQr, PrintButton } from './CardPrint'
import type { IssuedCard } from './types'

const PER_PAGE = 10 // 2 columns by 5 rows on A4

/** The reason dialog's text for a batch of n people. */
export const batchNote = (n: number) =>
  n === 1
    ? '1 person will get a new card. Their old card will stop working. The PIN stays the same.'
    : `${n} people will get a new card. Their old cards will stop working. PINs stay the same.`

/** "Select all" for the rows shown by the search, and the buttons for everyone selected, shown or not. */
export function SelectionBar(props: {
  shown: Person[]
  selected: ReadonlySet<string>
  onSelect: (selected: ReadonlySet<string>) => void
  onPrint: () => void
}) {
  const { shown, selected, onSelect, onPrint } = props
  const count = shown.filter((p) => selected.has(p.id)).length
  const all = count > 0 && count === shown.length
  function toggleAll() {
    const next = new Set(selected)
    for (const p of shown) {
      if (all) next.delete(p.id)
      else next.add(p.id)
    }
    onSelect(next)
  }
  return (
    <div className="selection">
      {shown.length > 0 && (
        <label className="pick">
          <input type="checkbox" checked={all} ref={(el) => void (el && (el.indeterminate = count > 0 && !all))} onChange={toggleAll} />
          Select all
        </label>
      )}
      {selected.size > 0 && (
        <div className="actions">
          <button type="button" className="btn" onClick={() => onSelect(new Set())}>
            Clear
          </button>
          <button type="button" className="btn primary" onClick={onPrint}>
            Print cards ({selected.size})
          </button>
        </div>
      )}
    </div>
  )
}

/** The new cards of a batch, 10 to an A4 page. `children` are more buttons beside Print. */
export function BatchPrint({ cards, children }: { cards: IssuedCard[]; children: ReactNode }) {
  const [qrs, setQrs] = useState<string[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    setFailed(false)
    Promise.all(cards.map((c) => makeQr(c.token))).then(
      (made) => current && setQrs(made),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [cards])

  const items = qrs ? cards.map((c, i) => ({ person: c.person, qr: qrs[i] })) : []
  const pages = Array.from({ length: Math.ceil(items.length / PER_PAGE) }, (_, i) => items.slice(i * PER_PAGE, (i + 1) * PER_PAGE))
  return (
    <section className="panel admin">
      {/* Only while this screen is open. It comes after app.css, so it replaces the single-card page size. */}
      <style>{'@media print { @page { size: A4 portrait; margin: 0; } }'}</style>
      <div className="toolbar no-print">
        <div>
          <h1 tabIndex={-1} className="page-title">Cards ready</h1>
          <p>{cards.length === 1 ? '1 card' : `${cards.length} cards`}</p>
        </div>
        <div className="actions">
          {qrs && !failed && <PrintButton />}
          {children}
        </div>
      </div>
      {failed ? (
        <p role="alert" className="field-error batch-failed">
          Some QR codes could not be made. Press Done, then print the cards again.
        </p>
      ) : (
        <>
          <p className="hint no-print">Print at 100% scale on A4.</p>
          <div className="sheets">
            {pages.map((page) => (
              <div key={page[0].person.id} className="sheet" data-testid="sheet">
                {page.map(({ person, qr }) => (
                  <IdCard key={person.id} person={person} qr={qr} />
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
