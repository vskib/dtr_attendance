import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, type Locator, type Page } from '@playwright/test'
import type { core } from '../src/e2eCore'
import { CARD_TOKEN } from './qr-video'

declare global {
  interface Window {
    __core: typeof core
  }
}

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** Fills in and submits the Add person form. The Officer view must be open. */
export async function register(page: Page, name: string, position: string, type?: string) {
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Position').fill(position)
  if (type) await page.getByLabel('Type').selectOption({ label: type })
  await page.getByRole('button', { name: 'Register' }).click()
}

/** Every row of one IndexedDB store, read without the app's own code. */
export async function idbAll(page: Page, store: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('barangay-dtr')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const req = open.result.transaction(name).objectStore(name).getAll()
          req.onsuccess = () => (open.result.close(), resolve(req.result))
          req.onerror = () => reject(req.error)
        }
      }),
    store,
  )
}

/** Starts the page clock at 8:00 AM Philippine time on a Monday, so the first scan is AM arrival at any hour. It keeps running. */
export async function startAt8am(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-21T00:00:00Z') })
}

/** Registers a person in the Officer view and gives that person's card the token shown in the test video. */
export async function registerWithTestCard(page: Page, name = 'Maria Santos'): Promise<string> {
  await page.goto('/#/officer')
  await register(page, name, 'Clerk')
  const tempPin = await page.getByTestId('temp-pin').innerText()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.evaluate(
    (tokenHash) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('barangay-dtr')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('cards', 'readwrite')
          const cards = tx.objectStore('cards')
          const all = cards.getAll()
          all.onsuccess = () => cards.put({ ...all.result[0], tokenHash })
          tx.oncomplete = () => (open.result.close(), resolve())
          tx.onerror = () => reject(tx.error)
        }
      }),
    sha256(CARD_TOKEN),
  )
  return tempPin
}

export const heading = (page: Page, name: string): Locator => page.getByRole('heading', { name, exact: true })
export const message = (page: Page, text: string | RegExp): Locator => page.getByRole('status').filter({ hasText: text })
export const digitsEntered = (page: Page, n: number): Locator => page.getByRole('img', { name: `${n} of 4 digits entered` })

export async function tapPin(page: Page, pin: string): Promise<void> {
  for (const digit of pin) await page.getByRole('button', { name: digit, exact: true }).click()
}

/** Opens the station and waits until the card in the video is read. */
export async function scanToPin(page: Page): Promise<void> {
  await page.goto('/#/')
  await expect(heading(page, 'Enter your PIN')).toBeVisible()
}

/** From now on the camera never starts, so a return to scanning stays on the scan screen. */
export async function holdCamera(page: Page): Promise<void> {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {})
  })
}

export async function slowDigest(page: Page, ms = 400) {
  await page.evaluate((delay) => {
    const orig = SubtleCrypto.prototype.digest
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    SubtleCrypto.prototype.digest = function (this: SubtleCrypto, ...args: any[]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return new Promise((r) => setTimeout(r, delay)).then(() => (orig as any).apply(this, args))
    } as typeof orig
  }, ms)
}

export async function decodeQr(page: Page, card = page.getByTestId('id-card')): Promise<string> {
  const svg = await card.locator('svg').evaluate((el) => new XMLSerializer().serializeToString(el))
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
