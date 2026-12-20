import { expect, test, type Page } from '@playwright/test'
import { digitsEntered, heading, holdCamera, idbAll, message, registerWithTestCard, scanToPin, tapPin } from './helpers'
import { CARD_TOKEN } from './qr-video'

/** Two 4-digit PINs that differ from the temporary one. */
const newPins = (tempPin: string) => ['2468', '1357', '8024'].filter((p) => p !== tempPin)

/** Enters the temporary PIN and waits for the new-PIN step. */
async function startFirstUse(page: Page, tempPin: string) {
  await scanToPin(page)
  await tapPin(page, tempPin)
  await expect(heading(page, 'Choose a new PIN')).toBeVisible()
}

async function chooseNewPin(page: Page, first: string, second: string) {
  await tapPin(page, first)
  await expect(heading(page, 'Enter the new PIN again')).toBeVisible()
  await expect(digitsEntered(page, 0)).toBeVisible()
  await tapPin(page, second)
}

/** Holds all PIN hashing until `window.release()`, and counts the hashes in `window.pinHashes`. */
async function holdPinHashing(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { release: () => void; pinHashes: number }
    const original = SubtleCrypto.prototype.deriveBits
    const released = new Promise<void>((resolve) => (w.release = resolve))
    w.pinHashes = 0
    SubtleCrypto.prototype.deriveBits = async function (this: SubtleCrypto, ...args: Parameters<typeof original>) {
      w.pinHashes++
      await released
      return original.apply(this, args)
    }
  })
}

test('scan, temporary PIN, new PIN twice: shows name, "AM arrival" and the time; Check records says 1 record', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  const [pin] = newPins(tempPin)
  const logs: string[] = []
  page.on('console', (m) => logs.push(m.text()))

  await scanToPin(page)
  await expect(page.getByText('Maria Santos')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Officer' })).toHaveCount(0)
  await tapPin(page, tempPin)
  await expect(heading(page, 'Choose a new PIN')).toBeVisible()
  await chooseNewPin(page, pin, pin)
  await expect(message(page, /^Maria Santos: AM arrival \d{1,2}:\d\d [AP]M$/)).toBeVisible()

  // the card is still in front of the camera, so it is read again
  await expect(message(page, 'Already recorded. Wait 1 minute before scanning again.')).toBeVisible({ timeout: 10_000 })

  const seen = logs.join('\n') + page.url() + (await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }])))
  for (const secret of [CARD_TOKEN, tempPin, pin]) expect(seen).not.toContain(secret)

  await page.goto('/#/officer')
  await page.getByRole('button', { name: 'Check records' }).click()
  await expect(page.getByRole('dialog').getByText('1 record is intact')).toBeVisible()
})

test('three wrong PINs lock; after a reload the card is still refused; after Unlock it works', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  const wrong = newPins(tempPin)[0]
  await scanToPin(page)
  await tapPin(page, wrong)
  await expect(message(page, 'Wrong PIN. 2 tries left.')).toBeVisible()
  await expect(digitsEntered(page, 0)).toBeVisible()
  await tapPin(page, wrong)
  await expect(message(page, 'Wrong PIN. 1 try left.')).toBeVisible()
  await expect(digitsEntered(page, 0)).toBeVisible()
  await tapPin(page, wrong)
  const locked = message(page, 'Locked after 3 wrong PINs. See the DTR officer.')
  await expect(locked).toBeVisible()

  await page.reload()
  await expect(locked).toBeVisible()
  expect(await idbAll(page, 'log')).toEqual([])

  await page.goto('/#/officer')
  await page.getByRole('button', { name: 'Unlock' }).click()
  await page.getByLabel('Reason').fill('Forgot the PIN')
  await page.getByRole('dialog').getByRole('button', { name: 'Unlock' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await startFirstUse(page, tempPin)
  await chooseNewPin(page, wrong, wrong)
  await expect(message(page, 'Maria Santos: AM arrival')).toBeVisible()
  expect(await idbAll(page, 'log')).toHaveLength(1)
})

test('30 seconds without input returns to scanning and saves nothing', async ({ page }) => {
  await page.clock.install()
  const tempPin = await registerWithTestCard(page)
  await startFirstUse(page, tempPin) // the limit covers every PIN step
  await holdCamera(page)
  await page.clock.runFor(20_000)
  await tapPin(page, '1') // a key press starts the 30 seconds again
  await page.clock.runFor(20_000)
  await expect(digitsEntered(page, 1)).toBeVisible()
  await page.clock.runFor(11_000)
  await expect(heading(page, 'Hold your card to the camera')).toBeVisible()
  expect(await idbAll(page, 'log')).toEqual([])
})

test('the PIN limit does not run during a slow submission', async ({ page }) => {
  await page.clock.install()
  const tempPin = await registerWithTestCard(page)
  await scanToPin(page)
  await holdPinHashing(page)
  await tapPin(page, tempPin)
  await expect(digitsEntered(page, 4)).toBeVisible()
  await page.clock.runFor(60_000)
  await page.keyboard.press('Escape') // input is ignored too
  await page.keyboard.press('Backspace')
  await page.getByRole('button', { name: 'Cancel' }).click({ force: true }) // marked as disabled
  await expect(digitsEntered(page, 4)).toBeVisible()
  await page.evaluate(() => (window as unknown as { release: () => void }).release())
  await expect(heading(page, 'Choose a new PIN')).toBeVisible()
})

test('two different new PINs: says so and asks for the new PIN again', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  const [pin, other] = newPins(tempPin)
  await startFirstUse(page, tempPin)
  await chooseNewPin(page, pin, other)
  await expect(message(page, 'The PINs did not match. Choose a new PIN.')).toBeVisible()
  await expect(heading(page, 'Choose a new PIN')).toBeVisible()
  expect(await idbAll(page, 'log')).toEqual([])
  await expect(digitsEntered(page, 0)).toBeVisible()
  await chooseNewPin(page, pin, pin)
  await expect(message(page, 'Maria Santos: AM arrival')).toBeVisible()
})

test('the temporary PIN is refused as the new PIN', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  await startFirstUse(page, tempPin)
  await chooseNewPin(page, tempPin, tempPin)
  await expect(message(page, 'Choose a different 4-digit PIN.')).toBeVisible()
  await expect(heading(page, 'Choose a new PIN')).toBeVisible()
  expect(await idbAll(page, 'log')).toEqual([])
})

test('a PIN reset during first use goes back to the first PIN step', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  const [pin] = newPins(tempPin)
  await startFirstUse(page, tempPin)
  await page.evaluate(async (old) => {
    const { db, resetPin } = window.__core
    const person = (await db.people.toArray())[0]
    let next: string
    do next = (await resetPin(db, person.id, 'test', new Date())).tempPin
    while (next === old)
  }, tempPin)
  await chooseNewPin(page, pin, pin)
  await expect(message(page, 'Wrong PIN. 2 tries left.')).toBeVisible()
  await expect(heading(page, 'Enter your PIN')).toBeVisible()
})

test('Cancel and Escape go back to scanning, forget the digits and save nothing', async ({ page }) => {
  await registerWithTestCard(page)
  await scanToPin(page)
  await tapPin(page, '12')
  await page.getByRole('button', { name: 'Cancel' }).click()
  // the card is still there, so a fresh PIN screen follows
  await expect(digitsEntered(page, 0)).toBeVisible()
  await tapPin(page, '12')
  await holdCamera(page)
  await page.keyboard.press('Escape')
  await expect(heading(page, 'Hold your card to the camera')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Officer' })).toBeVisible()
  expect(await idbAll(page, 'log')).toEqual([])
})

test('number keys, Backspace and Clear edit the PIN; a held key counts once', async ({ page }) => {
  await registerWithTestCard(page)
  await scanToPin(page)
  await page.keyboard.down('1')
  await page.keyboard.down('1') // repeats while held
  await page.keyboard.down('1')
  await page.keyboard.up('1')
  await expect(digitsEntered(page, 1)).toBeVisible()
  await page.keyboard.press('2')
  await page.keyboard.press('3')
  await expect(digitsEntered(page, 3)).toBeVisible()
  await page.keyboard.press('Backspace')
  await expect(digitsEntered(page, 2)).toBeVisible()
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(digitsEntered(page, 0)).toBeVisible()
})

test('a double tap on the fourth digit submits and records once', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  const [pin] = newPins(tempPin)
  await startFirstUse(page, tempPin)
  await chooseNewPin(page, pin, pin.slice(0, 3))
  await holdPinHashing(page)
  await page.getByRole('button', { name: pin[3], exact: true }).evaluate((key: HTMLButtonElement) => {
    key.click()
    key.click()
  })
  await expect(digitsEntered(page, 4)).toBeVisible()
  await page.evaluate(() => (window as unknown as { release: () => void }).release())
  await expect(message(page, 'Maria Santos: AM arrival')).toBeVisible()
  expect(await idbAll(page, 'log')).toHaveLength(1)
  // one submission: the temporary PIN is checked and the new PIN is hashed
  expect(await page.evaluate(() => (window as unknown as { pinHashes: number }).pinHashes)).toBe(2)
})

test('a double tap on the fourth digit of the new PIN does not start the second entry', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  await startFirstUse(page, tempPin)
  await tapPin(page, '246')
  await page.getByRole('button', { name: '8', exact: true }).dblclick()
  await expect(heading(page, 'Enter the new PIN again')).toBeVisible()
  await expect(digitsEntered(page, 0)).toBeVisible()
})

test('an extra tap right after a wrong PIN is ignored, even when the check is fast', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  const wrong = newPins(tempPin)[0]
  await scanToPin(page)
  await page.evaluate(() => {
    SubtleCrypto.prototype.deriveBits = () => Promise.resolve(new ArrayBuffer(32)) // at once, and never the right hash
  })
  await tapPin(page, wrong.slice(0, 3))
  await page.getByRole('button', { name: wrong[3], exact: true }).evaluate(async (key: HTMLButtonElement) => {
    key.click()
    await new Promise((resolve) => setTimeout(resolve, 150))
    key.click()
  })
  await expect(message(page, 'Wrong PIN. 2 tries left.')).toBeVisible()
  await expect(digitsEntered(page, 0)).toBeVisible()
})

test('a failed save says "Not recorded", then returns to scanning', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  await scanToPin(page)
  await page.evaluate(() => {
    SubtleCrypto.prototype.deriveBits = () => Promise.reject(new Error('blocked'))
  })
  await tapPin(page, tempPin)
  await expect(message(page, 'Not recorded. Please try again.')).toBeVisible()
  await expect(heading(page, 'Enter your PIN')).toBeVisible({ timeout: 10_000 }) // the card is read again

  await page.evaluate(() => {
    SubtleCrypto.prototype.digest = () => Promise.reject(new Error('blocked'))
  })
  await page.keyboard.press('Escape')
  await expect(message(page, 'Not recorded. Please try again.')).toBeVisible() // reading the card failed
})

test('a replaced card and a full day are refused with their own messages', async ({ page }) => {
  const tempPin = await registerWithTestCard(page)
  const [pin] = newPins(tempPin)
  await page.evaluate(
    async ({ token, tempPin, pin }) => {
      const { db, clockIn } = window.__core
      const noon = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10) + 'T04:00:00Z' // 12:00 in the Philippines
      for (let i = 0; i < 4; i++) {
        const at = new Date(new Date(noon).getTime() + i * 120_000)
        const r = await clockIn(db, i ? { token, pin } : { token, pin: tempPin, newPin: pin }, () => at)
        if (r.kind !== 'recorded') throw new Error(r.kind)
      }
    },
    { token: CARD_TOKEN, tempPin, pin },
  )
  await page.clock.install({ time: await page.evaluate(() => new Date(new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10) + 'T06:00:00Z').getTime()) })
  await page.goto('/#/')
  await expect(message(page, 'All 4 times for today are already recorded.')).toBeVisible()
  await page.evaluate(async () => {
    const { db, reissueCard } = window.__core
    await reissueCard(db, (await db.people.toArray())[0].id, 'test', new Date())
  })
  await expect(message(page, 'This card is no longer active. See the DTR officer.')).toBeVisible({ timeout: 10_000 })
})

test('8 clock-ins submitted together in a real browser keep a valid chain', async ({ page }) => {
  test.slow()
  await page.goto('/#/officer')
  await page.waitForFunction(() => '__core' in window)
  const result = await page.evaluate(async () => {
    const { db, registerPerson, clockIn, verifyDbChain } = window.__core
    const people = await Promise.all(
      Array.from({ length: 8 }, (_, i) => registerPerson(db, { name: `Person ${i}`, position: 'Tanod', personType: 'tanod' }, new Date())),
    )
    const results = await Promise.all(
      people.map(({ token, tempPin }) => clockIn(db, { token, pin: tempPin, newPin: tempPin === '2468' ? '1357' : '2468' }, () => new Date())),
    )
    return { kinds: results.map((r) => r.kind), chain: await verifyDbChain(db) }
  })
  expect(result.kinds).toEqual(Array(8).fill('recorded'))
  expect(result.chain).toEqual({ ok: true, count: 8 })
})
