import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import type { Person } from '../core/db'

/** The ID card: name, position and a QR that holds only the token. The temporary PIN shows on screen, never in print. */
export function CardPrint({ person, token, tempPin }: { person: Person; token: string; tempPin?: string }) {
  const [qr, setQr] = useState('')
  useEffect(() => {
    let current = true
    // margin 4 = the 4-module quiet zone
    void QRCode.toString(token, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' }).then((svg) => {
      if (current) setQr(svg)
    })
    return () => {
      current = false
    }
  }, [token])

  return (
    <div className="ready">
      <div className="id-card" data-testid="id-card">
        <div>
          <h3>{person.name}</h3>
          <p>{person.position}</p>
        </div>
        <div className="qr" role="img" aria-label={`QR code for ${person.name}`} dangerouslySetInnerHTML={{ __html: qr }} />
      </div>
      {tempPin && <TempPin pin={tempPin} />}
    </div>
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
