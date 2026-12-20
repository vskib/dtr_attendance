import { expect, test, type Page } from '@playwright/test'
import { decodeQr, idbAll, register, sha256, slowDigest } from './helpers'

const MM = 96 / 25.4
const TYPES = ['official', 'staff', 'tanod', 'bhw', 'other'] as const

/** Registers people straight through the core, then reloads so the list shows them. */
async function seed(page: Page, names: string[]) {
  await page.waitForFunction(() => window.__core)
  await page.evaluate(
    async ([all, types]) => {
      for (const [i, name] of all.entries()) {
        await window.__core.registerPerson(window.__core.db, { name, position: 'Clerk', personType: types[i % types.length] }, new Date())
      }
    },
    [names, TYPES] as const,
  )
  await page.reload()
  await expect(page.getByRole('listitem')).toHaveCount(names.length)
}
const numbered = (n: number) => Array.from({ length: n }, (_, i) => `Person ${String(i + 1).padStart(2, '0')}`)
const pick = (page: Page, name: string) => page.getByLabel(`Select ${name}`, { exact: true })
const cards = (page: Page) => page.getByTestId('id-card')
const submit = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Print cards' })

async function printBatch(page: Page, count: number) {
  await page.getByRole('button', { name: `Print cards (${count})` }).click()
  await page.getByLabel('Reason').fill('New design')
  await submit(page).click()
  await expect(page.getByRole('heading', { name: 'Cards ready' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeVisible()
  await expect(cards(page)).toHaveCount(count)
}

async function finishBatch(page: Page) {
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, finish' }).click()
}

/** The size in mm of every page of the PDF. The page size comes from the CSS. */
async function pdfPages(page: Page): Promise<{ w: number; h: number }[]> {
  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1')
  const boxes = [...pdf.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)]
  expect(boxes).toHaveLength([...pdf.matchAll(/\/Type\s*\/Page\b/g)].length)
  return boxes.map((b) => ({ w: (Number(b[1]) * 25.4) / 72, h: (Number(b[2]) * 25.4) / 72 }))
}
function expectSize(p: { w: number; h: number }, w: number, h: number) {
  expect(Math.abs(p.w - w)).toBeLessThan(0.6)
  expect(Math.abs(p.h - h)).toBeLessThan(0.6)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/#/officer')
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible()
})

test('12 of 13 people get new cards, and on both pages each QR is the active card of the person named on it', async ({ page }) => {
  const left = 'Person 07'
  await seed(page, numbered(13))
  await expect(page.getByRole('button', { name: /^Print cards/ })).toHaveCount(0)
  await page.getByLabel('Select all').check()
  await pick(page, left).uncheck()
  await printBatch(page, 12)
  await expect(page.getByText('12 cards', { exact: true })).toBeVisible()
  await expect(page.getByText('Use A4 paper, not Letter. Print at 100% scale.')).toBeVisible()
  await expect(page.getByText('Old cards no longer work. Check the printed cards before you press Done.')).toBeVisible()
  await expect(page.getByTestId('temp-pin')).toHaveCount(0)
  await expect(page.getByText('Temporary PIN')).toHaveCount(0)
  await expect(page.getByTestId('sheet')).toHaveCount(2)

  const people = await idbAll(page, 'people')
  const all = await idbAll(page, 'cards')
  const cardsOf = (name: string) => all.filter((c) => c.personId === people.find((p) => p.name === name)!.id)
  const tokens: string[] = []
  for (const [i, name] of numbered(13).filter((n) => n !== left).entries()) {
    await expect(cards(page).nth(i).getByRole('heading')).toHaveText(name)
    const token = await decodeQr(page, cards(page).nth(i))
    tokens.push(token)
    expect(cardsOf(name)).toHaveLength(2)
    expect(cardsOf(name).filter((c) => c.revokedAtUtc === null).map((c) => c.tokenHash)).toEqual([sha256(token)])
  }
  expect(cardsOf(left)).toMatchObject([{ revokedAtUtc: null }])
  const audit = await idbAll(page, 'audit')
  expect(audit.filter((a) => a.action === 'card_reissued').map((a) => a.reason)).toEqual(Array(12).fill('New design'))

  const stored = JSON.stringify([await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, location.href]), all, audit])
  for (const token of tokens) expect(stored).not.toContain(token)
})

test('Done asks first: Go back or Esc keeps the same cards, Yes returns to the list with nothing ticked', async ({ page }) => {
  await seed(page, ['Ana Reyes', 'Berto Cruz'])
  await page.getByLabel('Select all').check()
  await printBatch(page, 2)
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toHaveClass(/primary/)
  const done = page.getByRole('button', { name: 'Done' })
  await expect(done).not.toHaveClass(/primary/)
  const tokens = async () => [await decodeQr(page, cards(page).nth(0)), await decodeQr(page, cards(page).nth(1))]
  const before = await tokens()

  const dialog = page.getByRole('dialog', { name: 'Did all 2 cards print correctly?' })
  await done.click()
  await expect(dialog.getByText('After this, these cards cannot be printed again.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Go back' })).toBeFocused()
  await page.evaluate(() => (location.hash = '#/')) // leaving stays refused while the dialog is open
  await expect(page.getByText('Press Done first. This cannot be shown again.')).toBeVisible()
  await expect(dialog).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#/officer')
  await dialog.getByRole('button', { name: 'Go back' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(done).toBeFocused()
  expect(await tokens()).toEqual(before)

  await done.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await tokens()).toEqual(before)
  expect(await idbAll(page, 'cards')).toHaveLength(4)

  await finishBatch(page)
  await expect(page.getByRole('heading', { name: 'People' })).toBeFocused()
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Print cards/ })).toHaveCount(0)
})

test('the dialog names everyone selected and says who the search hides', async ({ page }) => {
  await seed(page, ['Ana Reyes', 'Berto Cruz', 'Carla Santos', 'Dina Lopez'])
  await page.getByLabel('Select all').check()
  await pick(page, 'Dina Lopez').uncheck()
  const dialog = page.getByRole('dialog')
  const open = async (search: string) => {
    await page.getByLabel('Search by name').fill(search)
    await page.getByRole('button', { name: 'Print cards (3)' }).click()
  }
  await open('r') // Ana Reyes, Berto Cruz and Carla Santos all match
  await expect(dialog.getByLabel('Reason')).toBeFocused()
  await expect(dialog.getByRole('listitem')).toHaveText([/^Ana Reyes.*Clerk$/, /^Berto Cruz.*Clerk$/, /^Carla Santos.*Clerk$/])
  await expect(dialog.getByText('shown in your search')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await open('a') // also finds Dina Lopez; only Berto Cruz is hidden
  await expect(dialog.getByText('1 is not shown in your search.')).toBeVisible()
  await expect(dialog.getByRole('listitem').filter({ hasText: 'Berto Cruz' })).toContainText('Not in search')
  await expect(dialog.getByRole('listitem').filter({ hasText: 'Ana Reyes' })).not.toContainText('Not in search')
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await open('ana')
  await expect(dialog.getByText('2 are not shown in your search.')).toBeVisible()
})

test('a single New card unticks that person only', async ({ page }) => {
  await seed(page, ['Ana Reyes', 'Berto Cruz'])
  await page.getByLabel('Select all').check()
  await page.getByRole('listitem').filter({ hasText: 'Ana Reyes' }).getByRole('button', { name: 'New card' }).click()
  await page.getByLabel('Reason').fill('Lost card')
  await page.getByRole('dialog').getByRole('button', { name: 'New card' }).click()
  await expect(page.getByRole('heading', { name: 'Card ready' })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click() // no second question for a single card
  await expect(pick(page, 'Ana Reyes')).not.toBeChecked()
  await expect(pick(page, 'Berto Cruz')).toBeChecked()
})

test('Select all picks only the rows shown, the selection survives a new search, and Clear empties it', async ({ page }) => {
  await seed(page, ['Ana Reyes', 'Ana Cruz', 'Berto Cruz'])
  await page.getByLabel('Search by name').fill('ana')
  await page.getByLabel('Select all').check()
  await page.getByLabel('Search by name').fill('')
  await expect(pick(page, 'Ana Reyes')).toBeChecked()
  await expect(pick(page, 'Ana Cruz')).toBeChecked()
  await expect(pick(page, 'Berto Cruz')).not.toBeChecked()
  await expect(page.getByLabel('Select all')).not.toBeChecked()
  await page.getByLabel('Search by name').fill('berto')
  await expect(page.getByRole('button', { name: 'Print cards (2)' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear' }).click()
  await page.getByLabel('Search by name').fill('')
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
})

test('the dialog says how many people; a blank reason does nothing', async ({ page }) => {
  await seed(page, ['Ana Reyes', 'Berto Cruz'])
  await pick(page, 'Ana Reyes').check()
  await page.getByRole('button', { name: 'Print cards (1)' }).click()
  await expect(page.getByText('1 person will get a new card. Their old card will stop working. The PIN stays the same.')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await pick(page, 'Berto Cruz').check()
  await page.getByRole('button', { name: 'Print cards (2)' }).click()
  await expect(page.getByText('2 people will get a new card. Their old cards will stop working. PINs stay the same.')).toBeVisible()
  await page.getByLabel('Reason').fill('   ')
  await submit(page).click()
  await expect(page.getByText('Enter a reason.')).toBeVisible()
  expect(await idbAll(page, 'cards')).toHaveLength(2)
  expect(await idbAll(page, 'audit')).toHaveLength(2)
})

test('a double click issues once; leaving is refused while saving and until Done', async ({ page }) => {
  const asked: string[] = []
  page.on('dialog', (d) => {
    asked.push(d.type())
    void d.dismiss()
  })
  await seed(page, ['Ana Reyes', 'Berto Cruz'])
  await page.getByLabel('Select all').check()
  await slowDigest(page, 1000)
  await page.getByRole('button', { name: 'Print cards (2)' }).click()
  await page.getByLabel('Reason').fill('New design')
  await submit(page).dblclick()
  await page.evaluate(() => (location.hash = '#/'))
  await expect(page.getByRole('alert').filter({ hasText: 'Please wait until this is saved.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Cards ready' })).toBeFocused()
  expect(await idbAll(page, 'cards')).toHaveLength(4)
  expect(await idbAll(page, 'audit')).toHaveLength(4)

  await page.getByRole('link', { name: 'Back to station' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Press Done first. This cannot be shown again.' })).toBeVisible()
  await expect(cards(page)).toHaveCount(2)
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => asked).toEqual(['beforeunload'])
  await finishBatch(page)
  await page.getByRole('link', { name: 'Back to station' }).click()
  await expect(page.getByRole('link', { name: 'Officer' })).toBeVisible()
})

test('when one QR cannot be made, Print is not offered', async ({ page }) => {
  await seed(page, ['Ana Reyes', 'Berto Cruz'])
  await page.evaluate(() => {
    let made = 0
    // each QR for a 22-character token allocates two 25 x 25 grids; the third one belongs to the second card
    window.Uint8Array = new Proxy(Uint8Array, {
      construct(target, args) {
        if (args[0] === 625 && ++made === 3) throw new Error('qr failed')
        return Reflect.construct(target, args)
      },
    })
  })
  await page.getByLabel('Select all').check()
  await page.getByRole('button', { name: 'Print cards (2)' }).click()
  await page.getByLabel('Reason').fill('New design')
  await submit(page).click()
  await expect(page.getByText('Some QR codes could not be made. Press Done, then print the cards again.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Done' }).click() // nothing to print, so nothing to ask
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible()
})

test('12 cards print on exactly 2 A4 pages, each card 85.6 x 54 mm and whole on its page', async ({ page }) => {
  await seed(page, numbered(12))
  await page.getByLabel('Select all').check()
  await printBatch(page, 12)
  const pages = await pdfPages(page)
  expect(pages).toHaveLength(2)
  for (const p of pages) expectSize(p, 210, 297)

  await page.setViewportSize({ width: 794, height: 1123 })
  await page.emulateMedia({ media: 'print' })
  const sheets = page.getByTestId('sheet')
  await expect(sheets).toHaveCount(2)
  for (const [s, count] of [10, 2].entries()) {
    const sheet = (await sheets.nth(s).boundingBox())!
    expect(sheet.height).toBeLessThanOrEqual(297 * MM)
    const own = sheets.nth(s).getByTestId('id-card')
    await expect(own).toHaveCount(count)
    for (let i = 0; i < count; i++) {
      const box = (await own.nth(i).boundingBox())!
      expect(Math.abs(box.width - 85.6 * MM)).toBeLessThan(0.5)
      expect(Math.abs(box.height - 54 * MM)).toBeLessThan(0.5)
      // whole on the paper, with room for the edge a printer cannot reach
      expect(box.y - sheet.y).toBeGreaterThan(5 * MM)
      expect(sheet.y + sheet.height - box.y - box.height).toBeGreaterThan(5 * MM)
      const svg = own.nth(i).locator('svg')
      const modules = await svg.evaluate((el) => Number(el.getAttribute('viewBox')!.split(' ')[2]))
      expect(((await svg.boundingBox())!.width / MM) * ((modules - 8) / modules)).toBeGreaterThanOrEqual(30)
    }
    const left = (await own.nth(0).boundingBox())!
    const right = (await own.nth(1).boundingBox())!
    expect(Math.abs(left.x - sheet.x - (sheet.x + sheet.width - right.x - right.width))).toBeLessThan(1) // centered
  }
  await expect(page.getByText('Print at 100% scale')).toBeHidden()
  await expect(page.getByText('Old cards no longer work.')).toBeHidden()
})

test('10 cards print on exactly 1 A4 page', async ({ page }) => {
  await seed(page, numbered(10))
  await page.getByLabel('Select all').check()
  await printBatch(page, 10)
  const pages = await pdfPages(page)
  expect(pages).toHaveLength(1)
  expectSize(pages[0], 210, 297)
})

test('a single card still prints on one 85.6 x 54 mm page, also after a batch', async ({ page }) => {
  await seed(page, ['Ana Reyes'])
  await pick(page, 'Ana Reyes').check()
  await printBatch(page, 1)
  await page.getByRole('button', { name: 'Done' }).click()
  const dialog = page.getByRole('dialog', { name: 'Did the card print correctly?' })
  await expect(dialog.getByText('After this, this card cannot be printed again.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Yes, finish' }).click()
  await register(page, 'Maria Santos', 'Clerk')
  await expect(cards(page).locator('svg')).toBeVisible()
  const pages = await pdfPages(page)
  expect(pages).toHaveLength(1)
  expectSize(pages[0], 85.6, 54)
})
