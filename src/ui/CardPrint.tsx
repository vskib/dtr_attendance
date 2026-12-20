import { useEffect, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import type { Person } from '../core/db'
import { Printer } from './icons'
import { typeColor, typeLabel } from './types'

/** The ID card: name, position and a QR that holds only the token. The temporary PIN shows on screen, never in print.
 * `children` are more buttons beside Print. Print is left out when there is no QR to print. */
export function CardPrint(props: { person: Person; token: string; tempPin?: string; children?: ReactNode }) {
  const { person, token, tempPin, children } = props
  const [qr, setQr] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    // margin 4 = the 4-module quiet zone
    setFailed(false)
    QRCode.toString(token, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' }).then(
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
          <div className="id-card" data-testid="id-card">
            <div className="card-band" data-testid="card-band" style={{ backgroundColor: typeColor(person.personType) }}>
              {typeLabel(person.personType)}
            </div>
            <div className="card-body">
              <div className="card-text" data-testid="card-text">
                <h3>{person.name}</h3>
                <p>{person.position}</p>
              </div>
              <div className="qr" role="img" aria-label={`QR code for ${person.name}`} dangerouslySetInnerHTML={{ __html: qr }} />
            </div>
          </div>
        )}
        {tempPin && <TempPin pin={tempPin} />}
      </div>
      <div className="actions no-print">
        {!failed && (
          <button type="button" className="btn" onClick={() => window.print()}>
            <Printer />
            Print
          </button>
        )}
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
