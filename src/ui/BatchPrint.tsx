import { useEffect, useId, useRef, useState } from 'react'
import type { Person } from '../core/db'
import { IdCard, makeQr, PrintButton } from './CardPrint'
import { Modal } from './Dialogs'
import type { IssuedCard } from './types'

const PER_PAGE = 10 // 2 columns by 5 rows on A4

/** The reason dialog's text for a batch of n people. */
export const batchNote = (n: number) =>
  n === 1
    ? '1 person will get a new card. Their old card will stop working. The PIN stays the same.'
    : `${n} people will get a new card. Their old cards will stop working. PINs stay the same.`

export interface BatchPerson { person: Person; hidden: boolean } // hidden: the search does not show this person

/** Everyone a dialog is about. `label` names the list for screen readers. */
export function BatchPeople({ people, label }: { people: BatchPerson[]; label: string }) {
  const hidden = people.filter((p) => p.hidden).length
  return (
    <>
      {hidden > 0 && (
        <p className="hidden-count">{hidden === 1 ? '1 is not shown in your search.' : `${hidden} are not shown in your search.`}</p>
      )}
      {/* focusable, so the keyboard can scroll it */}
      <ul className="batch-people" tabIndex={0} aria-label={label}>
        {people.map((p) => (
          <li key={p.person.id}>
            <div>
              <strong>{p.person.name}</strong>
              <p>{p.person.position}</p>
            </div>
            {p.hidden && <span className="tag">Not in search</span>}
          </li>
        ))}
      </ul>
    </>
  )
}

/** "Select all" for the rows shown by the search, and the buttons for everyone selected, shown or not. */
export function SelectionBar(props: {
  shown: Person[]
  selected: ReadonlySet<string>
  onSelect: (selected: ReadonlySet<string>) => void
  onPrint: () => void
  onSchedule: () => void
}) {
  const { shown, selected, onSelect, onPrint, onSchedule } = props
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
          <button type="button" className="btn" onClick={onSchedule}>
            Set schedule ({selected.size})
          </button>
          <button type="button" className="btn primary" onClick={onPrint}>
            Print cards ({selected.size})
          </button>
        </div>
      )}
    </div>
  )
}

/** Asked before the cards are gone for good. Esc means Go back. */
function FinishDialog({ count, onBack, onFinish }: { count: number; onBack: () => void; onFinish: () => void }) {
  const titleId = useId()
  return (
    <Modal titleId={titleId} busy={false} onClose={onBack}>
      <h2 id={titleId}>{count === 1 ? 'Did the card print correctly?' : `Did all ${count} cards print correctly?`}</h2>
      <p>{count === 1 ? 'After this, this card cannot be printed again.' : 'After this, these cards cannot be printed again.'}</p>
      <div className="actions">
        <button type="button" className="btn primary" autoFocus onClick={onBack}>
          Go back
        </button>
        <button type="button" className="btn" onClick={onFinish}>
          Yes, finish
        </button>
      </div>
    </Modal>
  )
}

/** The new cards of a batch, 10 to an A4 page. */
export function BatchPrint({ cards, onDone }: { cards: IssuedCard[]; onDone: () => void }) {
  const [qrs, setQrs] = useState<string[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [asking, setAsking] = useState(false)
  const done = useRef<HTMLButtonElement>(null)
  const wasAsking = useRef(false)
  useEffect(() => {
    if (wasAsking.current && !asking) done.current?.focus()
    wasAsking.current = asking
  }, [asking])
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
          {qrs && !failed && <PrintButton primary />}
          <button type="button" className="btn" ref={done} onClick={() => (failed ? onDone() : setAsking(true))}>
            Done
          </button>
        </div>
      </div>
      {failed ? (
        <p role="alert" className="field-error batch-failed">
          Some QR codes could not be made. Press Done, then print the cards again.
        </p>
      ) : (
        <>
          <p className="batch-warning no-print">Old cards no longer work. Check the printed cards before you press Done.</p>
          <p className="hint no-print">Use A4 paper, not Letter. Print at 100% scale.</p>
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
      {asking && <FinishDialog count={cards.length} onBack={() => setAsking(false)} onFinish={onDone} />}
    </section>
  )
}
