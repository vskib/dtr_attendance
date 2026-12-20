import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import QRCode from 'qrcode'
import type { Person } from '../core/db'
import { Printer } from './icons'
import { typeColor, typeLabel } from './types'

/** The QR as SVG markup. It holds only the token. */
export async function makeQr(token: string): Promise<string> {
  // margin 4 = the 4-module quiet zone
  return QRCode.toString(token, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' })
}

const ORG_NAME = 'Barangay Banga'
const ORG_PLACE = 'Tinambac, Camarines Sur'
const CARD_NOTE = 'Official attendance ID. If found, please return to the Barangay Hall.'

/** The card itself, the same for one card and for a batch. */
export function IdCard({ person, qr }: { person: Person; qr: string }) {
  return (
    <div className="id-card" data-testid="id-card" style={{ '--type': typeColor(person.personType) } as CSSProperties}>
      <div className="card-info" data-testid="card-text">
        <div className="card-org">
          <img src="/logo.png" alt="" />
          <span>
            <b>{ORG_NAME}</b>
            {ORG_PLACE}
          </span>
        </div>
        <div>
          <h3>{person.name}</h3>
          <p>{person.position}</p>
        </div>
        <div>
          {/* the type is spelled out, so it reads on a black-and-white print */}
          <span className="card-type" data-testid="card-band">{typeLabel(person.personType)}</span>
        </div>
      </div>
      <div className="card-scan">
        <div className="qr" role="img" aria-label={`QR code for ${person.name}`} dangerouslySetInnerHTML={{ __html: qr }} />
        <small>Hold to the camera</small>
      </div>
    </div>
  )
}

/** The back is the same on every card. */
function CardBack() {
  return (
    <div className="id-card card-back">
      <img src="/logo.png" alt="" />
      <p>{CARD_NOTE}</p>
      <div className="card-signature">Signature</div>
      <div className="card-foot">
        <b>Tala Banga</b>
        {ORG_PLACE}
      </div>
    </div>
  )
}

const PER_PAGE = 8 // 2 columns by 4 rows fits Short (Letter), A4 and Long paper

/** Each page of fronts is followed by its page of backs, so printing on both sides puts them together. */
export function CardSheets({ items }: { items: { person: Person; qr: string }[] }) {
  const pages = Array.from({ length: Math.ceil(items.length / PER_PAGE) }, (_, i) => items.slice(i * PER_PAGE, (i + 1) * PER_PAGE))
  return (
    <div className="sheets">
      {pages.map((page) => (
        <Fragment key={page[0].person.id}>
          <div className="sheet" data-testid="sheet">
            {page.map(({ person, qr }) => (
              <IdCard key={person.id} person={person} qr={qr} />
            ))}
          </div>
          <div className="sheet backs">
            {page.map(({ person }) => (
              <CardBack key={person.id} />
            ))}
          </div>
        </Fragment>
      ))}
    </div>
  )
}

export function PrintButton({ primary }: { primary?: boolean }) {
  return (
    <button type="button" className={primary ? 'btn primary' : 'btn'} onClick={() => window.print()}>
      <Printer />
      Print
    </button>
  )
}

/** One new card, ready to print. The temporary PIN shows on screen, never in print.
 * `children` are more buttons beside Print. Print is left out when there is no QR to print. */
export function CardPrint(props: { person: Person; token: string; tempPin?: string; children?: ReactNode }) {
  const { person, token, tempPin, children } = props
  const [qr, setQr] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    setFailed(false)
    makeQr(token).then(
      (svg) => current && setQr(svg),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [token])

  return (
    <>
      <div className="ready">
        {failed ? (
          <p role="alert" className="field-error qr-failed">
            The QR code could not be made. Press Done, then use New card.
          </p>
        ) : (
          <CardSheets items={[{ person, qr }]} />
        )}
        {tempPin && <TempPin pin={tempPin} />}
      </div>
      {!failed && <p className="hint no-print">Print on both sides, flip on the long edge, 100% scale.</p>}
      <div className="actions no-print">
        {!failed && <PrintButton />}
        {children}
      </div>
    </>
  )
}

export function TempPin({ pin }: { pin: string }) {
  return (
    <div className="no-print temp-pin-box">
      <p className="label">Temporary PIN</p>
      <strong data-testid="temp-pin">{pin}</strong>
      <p className="hint">Tell it to the employee privately. It stays on the People list until they choose their own.</p>
    </div>
  )
}
