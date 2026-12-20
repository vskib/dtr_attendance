import { useEffect, useState, type ReactNode } from 'react'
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

/** The card itself, the same for one card and for a batch. */
export function IdCard({ person, qr }: { person: Person; qr: string }) {
  return (
    <div className="id-card" data-testid="id-card">
      {/* the type name is printed in the stripe too, so it reads on a black-and-white print */}
      <div className="card-band" data-testid="card-band" style={{ backgroundColor: typeColor(person.personType) }}>
        <span>{typeLabel(person.personType)}</span>
      </div>
      <div className="card-body">
        <div className="card-text" data-testid="card-text">
          <p className="card-org">{ORG_NAME}</p>
          <h3>{person.name}</h3>
          <p>{person.position}</p>
        </div>
        <div className="qr" role="img" aria-label={`QR code for ${person.name}`} dangerouslySetInnerHTML={{ __html: qr }} />
      </div>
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
          <IdCard person={person} qr={qr} />
        )}
        {tempPin && <TempPin pin={tempPin} />}
      </div>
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
      <p className="hint">Shown once. Tell it to the employee privately.</p>
    </div>
  )
}
