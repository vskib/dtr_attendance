import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const GENERIC_ERROR = 'Something went wrong. Nothing was saved. Please try again.'

async function register(page: Page, name: string, position: string, type?: string) {
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Position').fill(position)
  if (type) await page.getByLabel('Type').selectOption({ label: type })
  await page.getByRole('button', { name: 'Register' }).click()
}

async function registerAndFinish(page: Page, name: string, position: string) {
  await register(page, name, position)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible()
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
  const svg = await page.getByTestId('id-card').locator('svg').evaluate((el) => new XMLSerializer().serializeToString(el))
  // the decoder runs only in this test, loaded from node_modules (the app itself does not use it yet)
  await page.route('**/qr-scanner-worker.min.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: readFileSync('node_modules/qr-scanner/qr-scanner-worker.min.js', 'utf8') }),
  )
  await page.addScriptTag({ content: readFileSync('node_modules/qr-scanner/qr-scanner.umd.min.js', 'utf8') })
  const decoded = await page.evaluate(async (markup) => {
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
    // @ts-expect-error global added by the script tag above
    const result = await window.QrScanner.scanImage(canvas, { returnDetailedScanResult: true })
    return result.data as string
  }, svg)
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
  expect(qr.width).toBeGreaterThanOrEqual((30 * 96) / 25.4)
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
