// What staff read at the station and on their ID card: Filipino first, English under it.
// To correct a translation, change the text after `fil:` here.
import type { Slot } from '../core/db'

export interface Words { fil: string; en: string }

export function Say({ w }: { w: Words }) {
  return (
    <>
      <span className="fil" lang="fil">{w.fil}</span>
      <span className="en">{w.en}</span>
    </>
  )
}

export const SCAN: Words = { fil: 'Itapat ang card sa camera', en: 'Hold your card to the camera' }
export const SCAN_HINT: Words = { fil: 'Ilagay ang QR code sa loob ng kahon.', en: 'Fit the QR code inside the square.' }
export const CAMERA_STARTING: Words = { fil: 'Binubuksan ang camera…', en: 'Starting camera…' }
export const CAMERA_READY: Words = { fil: 'Handa nang mag-scan', en: 'Ready to scan' }

export const PIN_TITLES = {
  pin: { fil: 'Ilagay ang PIN', en: 'Enter your PIN' },
  new: { fil: 'Gumawa ng PIN', en: 'Choose a new PIN' },
  again: { fil: 'Ilagay muli ang bagong PIN', en: 'Enter the new PIN again' },
}
export const wrongPin = (left: number): Words => ({ fil: `Mali ang PIN. ${left} pang subok.`, en: `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.` })
export const PINS_DIFFER: Words = { fil: 'Hindi magkapareho ang PIN. Gumawa ulit.', en: 'The PINs did not match. Choose a new PIN.' }
export const BAD_PIN: Words = { fil: 'Gumamit ng ibang 4 na numero.', en: 'Choose a different 4-digit PIN.' }
export const CLEAR: Words = { fil: 'Burahin', en: 'Clear' }
export const CANCEL: Words = { fil: 'Kanselahin', en: 'Cancel' }

export const THANKS: Words = { fil: 'Salamat!', en: 'Thank you' }
export const RECORDED: Record<Slot, Words> = {
  am_in: { fil: 'Naitala ang iyong pagdating sa umaga.', en: 'Your AM arrival is recorded.' },
  am_out: { fil: 'Naitala ang iyong pag-alis sa umaga.', en: 'Your AM departure is recorded.' },
  pm_in: { fil: 'Naitala ang iyong pagdating sa hapon.', en: 'Your PM arrival is recorded.' },
  pm_out: { fil: 'Naitala ang iyong pag-uwi sa hapon.', en: 'Your PM departure is recorded.' },
}
export const OFF_SCHEDULE: Words = { fil: 'Wala ka sa iskedyul ngayong araw.', en: 'Not on your schedule today.' }

export const ALREADY: Words = { fil: 'Naitala na', en: 'Already recorded' }
export const WAIT: Words = { fil: 'Maghintay ng 1 minuto.', en: 'Wait 1 minute before scanning again.' }
export const DAY_FULL: Words = { fil: 'Naitala na ang lahat ng oras ngayong araw.', en: 'All times for today are already recorded.' }
export const UNKNOWN_CARD: Words = { fil: 'Hindi kilala ang card', en: 'Card not recognized' }
export const OLD_CARD: Words = { fil: 'Hindi na gumagana ang card na ito. Lumapit sa DTR officer.', en: 'This card is no longer active. See the DTR officer.' }
export const LOCKED: Words = { fil: 'Naka-lock dahil sa 3 maling PIN. Lumapit sa DTR officer.', en: 'Locked after 3 wrong PINs. See the DTR officer.' }
export const NOT_SAVED: Words = { fil: 'Hindi naitala. Subukan ulit.', en: 'Not recorded. Please try again.' }
export const CAMERA_MISSING: Words = { fil: 'Hindi mabuksan ang camera. Payagan ang camera, tapos subukan ulit.', en: 'Camera not available. Allow camera access, then try again.' }
export const TRY_AGAIN: Words = { fil: 'Subukan ulit', en: 'Try again' }

export const CARD_SCAN: Words = { fil: 'Itapat sa camera', en: 'Hold to the camera' }
export const CARD_NOTE: Words = { fil: 'Kung mapulot, pakisauli sa Barangay Hall.', en: 'Official attendance ID. If found, please return to the Barangay Hall.' }
export const SIGNATURE: Words = { fil: 'Lagda', en: 'Signature' }
