import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

import { createHash } from 'node:crypto'
import { idbAll, register } from './helpers'

const GENERIC_ERROR = 'Something went wrong. Nothing was saved. Please try again.'

async function registerAndFinish(page: Page, name: string, position: string) {
  await register(page, name, position)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible()
}

async function slowDigest(page: Page, ms = 400) {
  await page.evaluate((delay) => {
    const orig = SubtleCrypto.prototype.digest
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    SubtleCrypto.prototype.digest = function (this: SubtleCrypto, ...args: any[]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return new Promise((r) => setTimeout(r, delay)).then(() => (orig as any).apply(this, args))
    } as typeof orig
  }, ms)
}

async function decodeQr(page: Page): Promise<string> {
  const svg = await page.getByTestId('id-card').locator('svg').evaluate((el) => new XMLSerializer().serializeToString(el))
  // the decoder runs only in tests, loaded from node_modules (the app itself does not use it yet)
  await page.route('**/qr-scanner-worker.min.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: readFileSync('node_modules/qr-scanner/qr-scanner-worker.min.js', 'utf8') }),
  )
  if (!(await page.evaluate(() => 'QrScanner' in window))) {
    await page.addScriptTag({ content: readFileSync('node_modules/qr-scanner/qr-scanner.umd.min.js', 'utf8') })
  }
  return page.evaluate(async (markup) => {
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }))
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 600
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 600, 600)
    ctx.drawImage(img, 0, 0, 600, 600)
    // @ts-expect-error global added by the script tag
    const result = await window.QrScanner.scanImage(canvas, { returnDetailedScanResult: true })
    return result.data as string
  }, svg)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/#/officer')
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible()
})

test('shows the test-version notice, and an empty list says so', async ({ page }) => {
  await expect(page.getByText('Test version: this page has no login yet. Do not use it for real records.')).toBeVisible()
  await expect(page.getByText('No people yet. Add the first person.')).toBeVisible()
})

test('registering shows a QR card and a 4-digit temporary PIN, and the person is listed', async ({ page }) => {
  await register(page, 'Maria Santos', 'Barangay Secretary', 'Staff')
  await expect(page.getByRole('heading', { name: 'Card ready' })).toBeVisible()
  const card = page.getByTestId('id-card')
  await expect(card).toContainText('Maria Santos')
  await expect(card).toContainText('Barangay Secretary')
  await expect(card.locator('svg')).toBeVisible()
  const pin = await page.getByTestId('temp-pin').innerText()
  expect(pin).toMatch(/^\d{4}$/)
  await expect(page.getByText('Shown once. Tell it to the employee privately.')).toBeVisible()

  await page.getByRole('button', { name: 'Done' }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'Maria Santos' })
  await expect(row).toContainText('Barangay Secretary')
  await expect(row).toContainText('Staff')
  await expect(page.getByTestId('temp-pin')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('Shown once')
  expect(page.url()).toBe('http://localhost:4173/#/officer')
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))
  expect(stored).toBe('[{},{}]')
})

test('the QR holds only a 22-character token and no name', async ({ page }) => {
  await register(page, 'Maria Santos', 'Barangay Secretary')
  const decoded = await decodeQr(page)
  expect(decoded).toMatch(/^[A-Za-z0-9_-]{22}$/)
  expect(decoded).not.toContain('Maria')
  expect(decoded).not.toContain('Santos')
})

test('in print view the QR is visible and the temporary PIN is hidden', async ({ page }) => {
  await register(page, 'Maria Santos', 'Barangay Secretary')
  await expect(page.getByTestId('temp-pin')).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  const card = page.getByTestId('id-card')
  await expect(card.locator('svg')).toBeVisible()
  await expect(card).toContainText('Maria Santos')
  await expect(page.getByTestId('temp-pin')).toBeHidden()
  await expect(page.getByText('Shown once. Tell it to the employee privately.')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden()
  const box = (await card.boundingBox())!
  expect(Math.abs(box.width - (85.6 * 96) / 25.4)).toBeLessThan(2)
  expect(Math.abs(box.height - (54 * 96) / 25.4)).toBeLessThan(2)
  const qr = (await card.locator('svg').boundingBox())!
  const modules = await card.locator('svg').evaluate((el) => Number(el.getAttribute('viewBox')!.split(' ')[2]))
  const symbolMm = (((qr.width * (modules - 8)) / modules) * 25.4) / 96 // without the 4-module quiet zone
  expect(symbolMm).toBeGreaterThanOrEqual(30)
})

test('a 40-character name and position fit on the printed card beside the QR', async ({ page }) => {
  const long = 'Maria Cristina Magdalena Dela Cruz Santos'.slice(0, 40)
  await register(page, long, 'Barangay Health Worker Coordinator X'.padEnd(40, 'Y'))
  await page.emulateMedia({ media: 'print' })
  const card = (await page.getByTestId('id-card').boundingBox())!
  const text = (await page.getByTestId('card-text').boundingBox())!
  const qr = (await page.getByTestId('id-card').locator('svg').boundingBox())!
  expect(text.y).toBeGreaterThanOrEqual(card.y)
  expect(text.y + text.height).toBeLessThanOrEqual(card.y + card.height)
  expect(text.x + text.width).toBeLessThanOrEqual(qr.x + 0.5)
  expect(qr.x + qr.width).toBeLessThanOrEqual(card.x + card.width)
  expect(qr.y + qr.height).toBeLessThanOrEqual(card.y + card.height)
})

test('a blank name shows an error and adds nobody', async ({ page }) => {
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText('Enter a name.')).toBeVisible()
  await expect(page.getByText('Enter a position.')).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('heading', { name: 'Card ready' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('No people yet. Add the first person.')).toBeVisible()
})

test('a blank position alone shows only the position error', async ({ page }) => {
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByLabel('Name').fill('Jose Reyes')
  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText('Enter a position.')).toBeVisible()
  await expect(page.getByText('Enter a name.')).toHaveCount(0)
})

test('New card and Reset PIN do nothing without a reason', async ({ page }) => {
  await registerAndFinish(page, 'Maria Santos', 'Barangay Secretary')
  for (const action of ['New card', 'Reset PIN']) {
    await page.getByRole('listitem').filter({ hasText: 'Maria Santos' }).getByRole('button', { name: action }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: action }).click()
    await expect(dialog.getByText('Enter a reason.')).toBeVisible()
    await dialog.getByLabel('Reason').fill('   ')
    await dialog.getByRole('button', { name: action }).click()
    await expect(dialog.getByText('Enter a reason.')).toBeVisible()
    await expect(page.getByTestId('id-card')).toHaveCount(0)
    await expect(page.getByTestId('temp-pin')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
  }
})

test('New card with a reason shows the card and no PIN; Reset PIN shows a PIN and no card', async ({ page }) => {
  await registerAndFinish(page, 'Maria Santos', 'Barangay Secretary')
  const row = page.getByRole('listitem').filter({ hasText: 'Maria Santos' })

  await row.getByRole('button', { name: 'New card' }).click()
  await page.getByLabel('Reason').fill('Lost card')
  await page.getByRole('dialog').getByRole('button', { name: 'New card' }).click()
  await expect(page.getByTestId('id-card')).toContainText('Maria Santos')
  await expect(page.getByTestId('temp-pin')).toHaveCount(0)
  await page.getByRole('button', { name: 'Done' }).click()

  await row.getByRole('button', { name: 'Reset PIN' }).click()
  await page.getByLabel('Reason').fill('Forgot PIN')
  await page.getByRole('dialog').getByRole('button', { name: 'Reset PIN' }).click()
  await expect(page.getByTestId('temp-pin')).toHaveText(/^\d{4}$/)
  await expect(page.getByText('Shown once. Tell it to the employee privately.')).toBeVisible()
  await expect(page.getByTestId('id-card')).toHaveCount(0)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByTestId('temp-pin')).toHaveCount(0)
})

test('Esc cancels a reason dialog', async ({ page }) => {
  await registerAndFinish(page, 'Maria Santos', 'Barangay Secretary')
  await page.getByRole('button', { name: 'New card' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('id-card')).toHaveCount(0)
})

test('Unlock is offered only for a locked person, asks for a reason, then unlocks', async ({ page }) => {
  await registerAndFinish(page, 'Maria Santos', 'Barangay Secretary')
  await registerAndFinish(page, 'Jose Reyes', 'Treasurer')
  await expect(page.getByRole('button', { name: 'Unlock' })).toHaveCount(0)
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('barangay-dtr')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('credentials', 'readwrite')
          const store = tx.objectStore('credentials')
          const all = store.getAll()
          all.onsuccess = () => {
            const first = all.result[0]
            store.put({ ...first, failedAttempts: 3, lockedAtUtc: new Date().toISOString() })
          }
          tx.oncomplete = () => (open.result.close(), resolve())
          tx.onerror = () => reject(tx.error)
        }
      }),
  )
  await page.reload()
  await expect(page.getByText('Locked')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Unlock' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Unlock' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Unlock' }).click()
  await expect(dialog.getByText('Enter a reason.')).toBeVisible()
  await dialog.getByLabel('Reason').fill('Verified in person')
  await dialog.getByRole('button', { name: 'Unlock' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Locked')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Unlock' })).toHaveCount(0)
})

test('two people with the same name show their positions in the list', async ({ page }) => {
  await registerAndFinish(page, 'Pedro Santos', 'Clerk')
  await registerAndFinish(page, 'Pedro Santos', 'Treasurer')
  const rows = page.getByRole('listitem').filter({ hasText: 'Pedro Santos' })
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Clerk' })).toHaveCount(1)
  await expect(rows.filter({ hasText: 'Treasurer' })).toHaveCount(1)
})

test('search narrows the list by name, and says so when no one matches', async ({ page }) => {
  await registerAndFinish(page, 'Maria Santos', 'Barangay Secretary')
  await registerAndFinish(page, 'Jose Reyes', 'Treasurer')
  await page.getByLabel('Search by name').fill('mar')
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await expect(page.getByRole('listitem')).toContainText('Maria Santos')
  await page.getByLabel('Search by name').fill('zzz')
  await expect(page.getByText('No one matches that name.')).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(0)
})

test('Check records on an empty log says "All 0 records are intact"', async ({ page }) => {
  await page.getByRole('button', { name: 'Check records' }).click()
  const dialog = page.getByRole('dialog', { name: 'Check records' })
  await expect(dialog.getByText('All 0 records are intact')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toHaveCount(0)
})

test('Check records names the first bad record when the log was changed', async ({ page }) => {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('barangay-dtr')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('log', 'readwrite')
          tx.objectStore('log').put({
            v: 1, seq: 1, id: 'x', personId: 'p', type: 'scan', slot: 'am_in', atUtc: '2026-12-20T00:00:00.000Z',
            localDate: '2026-12-20', deviceId: 'd', replaces: null, prevHash: '0'.repeat(64), hash: 'not-a-real-hash',
          })
          tx.oncomplete = () => (open.result.close(), resolve())
          tx.onerror = () => reject(tx.error)
        }
      }),
  )
  await page.getByRole('button', { name: 'Check records' }).click()
  await expect(page.getByRole('dialog').getByText('Problem found at record 1')).toBeVisible()
})

test('the station page has an Officer link, and the officer page links back', async ({ page }) => {
  await page.goto('/#/')
  await page.getByRole('link', { name: 'Officer' }).click()
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to station' }).click()
  await expect(page.getByRole('link', { name: 'Officer' })).toBeVisible()
})

test('the header clock shows Philippine time', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-20T00:35:00Z') })
  await page.goto('/#/officer')
  await expect(page.getByTestId('clock')).toContainText('8:35 AM')
  await expect(page.getByTestId('date')).toContainText('Sunday')
  await expect(page.getByTestId('date')).toContainText('December 20, 2026')
})

test.describe('error handling', () => {
  test('a failing save shows a plain message', async ({ page }) => {
    await page.getByRole('button', { name: 'Add person' }).click()
    await page.getByLabel('Name').fill('Maria Santos')
    await page.getByLabel('Position').fill('Clerk')
    await page.evaluate(() => {
      // hashing is the first step of a save, so a failure here means nothing is written
      SubtleCrypto.prototype.digest = () => Promise.reject(new Error('blocked'))
    })
    await page.getByRole('button', { name: 'Register' }).click()
    await expect(page.getByText(GENERIC_ERROR)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Card ready' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByText('No people yet. Add the first person.')).toBeVisible()
  })
})

test.describe('one-time card and PIN', () => {
  const LEAVE_SECRET = 'Press Done first. This cannot be shown again.'
  const LEAVE_BUSY = 'Please wait until this is saved.'

  test('Back to station is refused while the card is on screen; after Done it works', async ({ page }) => {
    await register(page, 'Maria Santos', 'Clerk')
    await page.getByRole('link', { name: 'Back to station' }).click()
    await expect(page.getByRole('alert').filter({ hasText: LEAVE_SECRET })).toBeVisible()
    await expect(page.getByTestId('id-card')).toBeVisible()
    await expect(page.getByTestId('temp-pin')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('#/officer')
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('alert').filter({ hasText: LEAVE_SECRET })).toHaveCount(0)
    await page.getByRole('link', { name: 'Back to station' }).click()
    await expect(page.getByRole('link', { name: 'Officer' })).toBeVisible()
  })

  test('the browser Back button is refused while the card is on screen', async ({ page }) => {
    await page.goto('/#/')
    await page.getByRole('link', { name: 'Officer' }).click()
    await register(page, 'Maria Santos', 'Clerk')
    await page.goBack()
    await expect(page.getByRole('alert').filter({ hasText: LEAVE_SECRET })).toBeVisible()
    await expect(page.getByTestId('id-card')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('#/officer')
  })

  test('an edited address is refused while a temporary PIN is on screen', async ({ page }) => {
    await registerAndFinish(page, 'Maria Santos', 'Clerk')
    await page.getByRole('button', { name: 'Reset PIN' }).click()
    await page.getByLabel('Reason').fill('Forgot')
    await page.getByRole('dialog').getByRole('button', { name: 'Reset PIN' }).click()
    await expect(page.getByTestId('temp-pin')).toBeVisible()
    await page.evaluate(() => (location.hash = '#/'))
    await expect(page.getByRole('alert').filter({ hasText: LEAVE_SECRET })).toBeVisible()
    await expect(page.getByTestId('temp-pin')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('#/officer')
  })

  test('leaving is refused while a save is running, then the card still appears', async ({ page }) => {
    await slowDigest(page)
    await page.getByRole('button', { name: 'Add person' }).click()
    await page.getByLabel('Name').fill('Maria Santos')
    await page.getByLabel('Position').fill('Clerk')
    await page.getByRole('button', { name: 'Register' }).click()
    await page.getByRole('link', { name: 'Back to station' }).click()
    await expect(page.getByRole('alert').filter({ hasText: LEAVE_BUSY })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Card ready' })).toBeVisible()
    await expect(page.getByTestId('temp-pin')).toBeVisible()
  })

  test('closing the tab asks first while the card is on screen, not after Done', async ({ page }) => {
    const types: string[] = []
    page.on('dialog', (d) => {
      types.push(d.type())
      void d.dismiss()
    })
    await register(page, 'Maria Santos', 'Clerk')
    await page.close({ runBeforeUnload: true })
    await expect.poll(() => types).toEqual(['beforeunload'])
    expect(page.isClosed()).toBe(false)
    await page.getByRole('button', { name: 'Done' }).click()
    await page.close({ runBeforeUnload: true })
    await expect.poll(() => page.isClosed()).toBe(true)
    expect(types).toEqual(['beforeunload'])
  })

  test('closing the tab asks first while a save is running', async ({ page }) => {
    const types: string[] = []
    page.on('dialog', (d) => {
      types.push(d.type())
      void d.dismiss()
    })
    await slowDigest(page, 1500)
    await page.getByRole('button', { name: 'Add person' }).click()
    await page.getByLabel('Name').fill('Maria Santos')
    await page.getByLabel('Position').fill('Clerk')
    await page.getByRole('button', { name: 'Register' }).click()
    await page.close({ runBeforeUnload: true })
    await expect.poll(() => types).toEqual(['beforeunload'])
  })

  test('the token and PIN are not in the address, storage, console or any request while the card is on screen', async ({ page }) => {
    const logs: string[] = []
    const requests: string[] = []
    page.on('console', (m) => logs.push(m.text()))
    page.on('pageerror', (e) => logs.push(String(e)))
    page.on('request', (r) => requests.push(r.url()))
    await register(page, 'Maria Santos', 'Clerk')
    const pin = await page.getByTestId('temp-pin').innerText()
    const token = await decodeQr(page)
    expect(page.url()).not.toContain(token)
    expect(page.url()).not.toContain(pin)
    const storage = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))
    expect(storage).toBe('[{},{}]')
    const all = JSON.stringify(await idbAll(page, 'cards')) + JSON.stringify(await idbAll(page, 'credentials')) + JSON.stringify(await idbAll(page, 'audit'))
    expect(all).not.toContain(token)
    expect(all).not.toContain(`"${pin}"`)
    expect(logs.join('\n')).not.toContain(token)
    expect(logs.join('\n')).not.toContain(pin)
    expect(requests.filter((u) => !u.startsWith('http://localhost:4173/') && !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([])
  })

  test('the QR failing shows a plain message instead of an empty card', async ({ page }) => {
    await page.evaluate(() => {
      const Orig = Uint8Array
      // the QR matrix for a 22-character token is 25 x 25; fail only that allocation
      window.Uint8Array = new Proxy(Orig, {
        construct(target, args) {
          if (args[0] === 625) throw new Error('qr failed')
          return Reflect.construct(target, args)
        },
      })
    })
    await register(page, 'Maria Santos', 'Clerk')
    await expect(page.getByText('The QR code could not be made. Press Done, then use New card.')).toBeVisible()
    await expect(page.getByTestId('id-card').locator('svg')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Print' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Done' })).toBeVisible()
  })

  test('focus goes to the new heading and back to the button that opened a dialog', async ({ page }) => {
    await register(page, 'Maria Santos', 'Clerk')
    await expect(page.getByRole('heading', { name: 'Card ready' })).toBeFocused()
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('heading', { name: 'People' })).toBeFocused()
    const newCard = page.getByRole('button', { name: 'New card' })
    await newCard.click()
    await page.keyboard.press('Escape')
    await expect(newCard).toBeFocused()
    const check = page.getByRole('button', { name: 'Check records' })
    await check.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
    await expect(check).toBeFocused()
  })
})

test.describe('double submission and Esc while saving', () => {
  test('a double click on Add person saves one person and one audit row', async ({ page }) => {
    await slowDigest(page)
    await page.getByRole('button', { name: 'Add person' }).click()
    await page.getByLabel('Name').fill('Maria Santos')
    await page.getByLabel('Position').fill('Clerk')
    await page.getByRole('button', { name: 'Register' }).dblclick()
    await expect(page.getByRole('heading', { name: 'Card ready' })).toBeVisible()
    expect(await idbAll(page, 'people')).toHaveLength(1)
    expect(await idbAll(page, 'audit')).toHaveLength(1)
  })

  test('a double click on New card gives one reissue and one audit row', async ({ page }) => {
    await registerAndFinish(page, 'Maria Santos', 'Clerk')
    await slowDigest(page)
    await page.getByRole('button', { name: 'New card' }).click()
    await page.getByLabel('Reason').fill('Lost card')
    await page.getByRole('dialog').getByRole('button', { name: 'New card' }).dblclick()
    await expect(page.getByRole('heading', { name: 'Card ready' })).toBeVisible()
    const audit = await idbAll(page, 'audit')
    expect(audit.filter((a) => a.action === 'card_reissued')).toHaveLength(1)
    expect(audit).toHaveLength(2)
    expect(await idbAll(page, 'cards')).toHaveLength(2)
  })

  test('Esc twice while New card is saving still shows the card, and its token is the one active card', async ({ page }) => {
    await registerAndFinish(page, 'Maria Santos', 'Clerk')
    await slowDigest(page)
    await page.getByRole('button', { name: 'New card' }).click()
    await page.getByLabel('Reason').fill('Lost card')
    await page.getByRole('dialog').getByRole('button', { name: 'New card' }).click()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: 'Card ready' })).toBeVisible()
    const token = await decodeQr(page)
    const active = (await idbAll(page, 'cards')).filter((c) => c.revokedAtUtc === null)
    expect(active).toHaveLength(1)
    expect(active[0].tokenHash).toBe(createHash('sha256').update(token).digest('hex'))
  })
})

const BANDS = [
  ['Official', 'rgb(184, 51, 26)'],
  ['Staff', 'rgb(31, 78, 140)'],
  ['Tanod', 'rgb(47, 107, 58)'],
  ['BHW', 'rgb(107, 63, 160)'],
  ['Other', 'rgb(87, 83, 78)'],
] as const

async function expectBand(page: Page, label: string, color: string) {
  const card = page.getByTestId('id-card')
  const band = page.getByTestId('card-band')
  await expect(band).toHaveText(label)
  await expect(band).toHaveCSS('background-color', color)
  await expect(band).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(band).toHaveCSS('font-weight', '700')
  expect(await band.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(11)
  expect(await band.evaluate((el) => getComputedStyle(el).getPropertyValue('print-color-adjust'))).toBe('exact')
  const c = (await card.boundingBox())!
  const b = (await band.boundingBox())!
  const qr = (await card.locator('svg').boundingBox())!
  expect(Math.abs(b.width - c.width)).toBeLessThan(1)
  expect(Math.abs(b.height - (7 * 96) / 25.4)).toBeLessThan(2)
  expect(Math.abs(b.y - c.y)).toBeLessThan(1)
  expect(qr.y).toBeGreaterThanOrEqual(b.y + b.height)
  expect(qr.y + qr.height).toBeLessThanOrEqual(c.y + c.height)
  expect(Math.abs(c.height - (54 * 96) / 25.4)).toBeLessThan(2)
}

for (const [label, color] of BANDS) {
  test(`the ${label} card has a ${color} band with the type name in print view`, async ({ page }) => {
    await register(page, 'Maria Santos', 'Barangay Secretary', label)
    await page.emulateMedia({ media: 'print' })
    await expectBand(page, label, color)
  })
}

test('a reissued card shows the type band, and a 40-character text still fits under it', async ({ page }) => {
  await register(page, 'Maria Cristina Magdalena Dela Cruz Sant', 'Barangay Health Worker Coordinator YYYY', 'BHW')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'New card' }).click()
  await page.getByLabel('Reason').fill('Lost card')
  await page.getByRole('dialog').getByRole('button', { name: 'New card' }).click()
  await page.emulateMedia({ media: 'print' })
  await expectBand(page, 'BHW', 'rgb(107, 63, 160)')
  const band = (await page.getByTestId('card-band').boundingBox())!
  const text = (await page.getByTestId('card-text').boundingBox())!
  expect(text.y).toBeGreaterThanOrEqual(band.y + band.height)
})
