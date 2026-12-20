import { jsPDF } from 'jspdf'
import autoTable, { type CellDef } from 'jspdf-autotable'
import type { Dtr } from '../core/dtr'

const W = 95 // one copy is 95 mm wide; two fit on A4 with a 20 mm gap
const LEFT = [5, 110]
const monthName = (month: string) =>
  new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Centered text, made smaller until it fits the width. */
function fit(doc: jsPDF, text: string, x: number, y: number, width: number, size: number, bold = false) {
  doc.setFont('helvetica', bold ? 'bold' : 'normal')
  let s = size
  doc.setFontSize(s)
  while (s > 4 && doc.getTextWidth(text) > width) doc.setFontSize((s -= 0.5))
  doc.text(text, x + width / 2, y, { align: 'center' })
}

const hm = (min: number): [string, string] => (min > 0 ? [String(Math.floor(min / 60)), String(min % 60)] : ['', ''])

export interface Signed { name: string; date: string }

function drawCopy(doc: jsPDF, d: Dtr, x: number, signed: Signed | undefined) {
  doc.setTextColor(0)
  doc.setFont('helvetica', 'normal').setFontSize(7)
  doc.text('Civil Service Form No. 48', x, 10)
  fit(doc, 'DAILY TIME RECORD', x, 17, W, 11, true)
  fit(doc, d.person.name, x, 26, W - 6, 10, true)
  doc.setLineWidth(0.2).line(x + 8, 27.5, x + W - 8, 27.5)
  fit(doc, '(Name)', x, 30.5, W, 6.5)
  fit(doc, `For the month of ${monthName(d.month)}`, x, 36, W, 8)
  fit(doc, 'Official hours for arrival and departure', x, 41, W - 6, 6.5)
  fit(doc, d.hours, x, 45, W - 6, 7)

  const body: (string | CellDef)[][] = []
  for (let day = 1; day <= 31; day++) {
    const r = d.rows.find((row) => row.day === day)
    if (!r) {
      body.push([{ content: String(day) }, '', '', '', '', '', ''])
      continue
    }
    const dayText = `${day}${r.missingScan ? '*' : ''}${r.offSchedule ? '#' : ''}`
    const [h, m] = hm(r.undertimeMin)
    const slots = (['am_in', 'am_out', 'pm_in', 'pm_out'] as const).map((s) => r.times[s] ?? '')
    if (r.word && slots.every((t) => !t)) {
      body.push([dayText, { content: r.word, colSpan: 4, styles: { halign: 'center', fontStyle: 'italic' } }, h, m])
    } else {
      const cells: (string | CellDef)[] = slots.map((t) => ({ content: t }))
      const free = slots.indexOf('')
      if (r.word && free >= 0) cells[free] = { content: r.word, styles: { fontSize: 5, fontStyle: 'italic' } }
      body.push([dayText, ...cells, h, m])
    }
  }
  const [th, tm] = [String(Math.floor(d.totalUndertimeMin / 60)), String(d.totalUndertimeMin % 60)]
  body.push([{ content: 'Total', colSpan: 5, styles: { halign: 'right', fontStyle: 'bold' } }, th, tm])

  autoTable(doc, {
    startY: 47.5,
    margin: { left: x },
    tableWidth: W,
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 6, cellPadding: 0.35, halign: 'center', valign: 'middle', lineColor: 0, lineWidth: 0.15, textColor: 0, overflow: 'ellipsize' },
    headStyles: { fillColor: 255, textColor: 0, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 9 }, 1: { cellWidth: 16 }, 2: { cellWidth: 16 }, 3: { cellWidth: 16 }, 4: { cellWidth: 16 }, 5: { cellWidth: 11 }, 6: { cellWidth: 11 } },
    head: [
      [{ content: 'Day', rowSpan: 2 }, { content: 'A.M.', colSpan: 2 }, { content: 'P.M.', colSpan: 2 }, { content: 'Undertime', colSpan: 2 }],
      ['Arrival', 'Departure', 'Arrival', 'Departure', 'Hours', 'Minutes'],
    ],
    body,
  })
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5

  doc.setFont('helvetica', 'normal').setFontSize(6.5)
  const certify =
    'I certify on my honor that the above is a true and correct report of the hours of work performed, record of which was made daily at the time of arrival and departure from office.'
  const lines: string[] = doc.splitTextToSize(certify, W - 4)
  doc.text(lines, x + 2, y)
  y += lines.length * 2.8 + 9
  doc.line(x + 15, y, x + W - 15, y)
  fit(doc, '(Signature)', x, y + 3, W, 6)
  y += 9
  doc.setFontSize(6.5).text('VERIFIED as to the prescribed office hours:', x + 2, y)
  y += 9
  if (signed) fit(doc, signed.name, x, y - 1.2, W - 30, 8, true)
  doc.line(x + 15, y, x + W - 15, y)
  fit(doc, 'In Charge', x, y + 3, W, 6.5)
  y += 9
  doc.setFontSize(6.5).text('Date approved:', x + 2, y)
  if (signed) doc.text(signed.date, x + 26, y)
  doc.line(x + 24, y + 0.5, x + W - 15, y + 0.5)

  y += 7
  const notes: string[] = []
  if (d.rows.some((r) => r.missingScan)) notes.push('* A scan is missing. Undertime may be incomplete.')
  if (d.rows.some((r) => r.offSchedule)) notes.push('# Not on regular schedule.')
  if (d.rows.some((r) => Object.values(r.times).some((t) => t.endsWith(' M')))) notes.push('M Entered by hand.')
  // a special day with all four times has no free cell for its word
  const named = d.rows.filter((r) => r.word && Object.values(r.times).filter(Boolean).length === 4)
  if (named.length > 0) notes.push(named.map((r) => `${r.day}: ${r.word}`).join(', '))
  doc.setFontSize(5.5).text(notes, x + 2, y)
}

/** One A4 page per person, with two identical copies side by side. Draws the rows it is given and computes nothing. */
/** `signed` holds, per person ID, who approved exactly these rows. */
export function buildDtrPdf(dtrs: Dtr[], signed: ReadonlyMap<string, Signed> = new Map()): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
  dtrs.forEach((d, i) => {
    if (i > 0) doc.addPage()
    LEFT.forEach((x) => drawCopy(doc, d, x, signed.get(d.person.id)))
  })
  return doc
}
