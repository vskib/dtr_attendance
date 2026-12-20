import { expect, test, type Page } from '@playwright/test'
import { heading, idbAll, message, registerWithTestCard, scanToPin } from './helpers'

const NO_CAMERA = 'Camera not available. Allow camera access, then try again.'

/** Keeps every camera stream the page opens in `window.streams`. `blank` gives a plain picture with no QR code. */
async function watchCamera(page: Page, blank = false) {
  await page.addInitScript((useBlank) => {
    const w = window as unknown as { streams: MediaStream[] }
    w.streams = []
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      let stream: MediaStream
      if (useBlank) {
        const canvas = document.createElement('canvas')
        const draw = () => {
          canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height)
          requestAnimationFrame(draw)
        }
        canvas.width = 640
        canvas.height = 480
        draw()
        stream = canvas.captureStream()
      } else {
        stream = await original(constraints)
      }
      w.streams.push(stream)
      return stream.clone() // qr-scanner removes the tracks of the stream it stops
    }
    const stop = MediaStreamTrack.prototype.stop
    const live = new Set<MediaStreamTrack>()
    Object.assign(w, { live })
    const clone = MediaStream.prototype.clone
    MediaStream.prototype.clone = function () {
      const copy = clone.call(this)
      copy.getTracks().forEach((t) => live.add(t))
      return copy
    }
    MediaStreamTrack.prototype.stop = function () {
      live.delete(this)
      stop.call(this)
    }
  }, blank)
}
const liveTracks = (page: Page) => page.evaluate(() => (window as unknown as { live: Set<MediaStreamTrack> }).live.size)

test('an unrelated QR code shows "Card not recognized", and the app keeps running', { tag: '@other-qr' }, async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  await page.goto('/#/')
  const refused = message(page, 'Card not recognized')
  await expect(refused).toBeVisible()
  await page.waitForFunction(() => document.querySelector('video')) // back to scanning; too short to see by normal polling
  await expect(refused).toBeVisible() // the code is read again
  expect(page.url()).toBe(`${test.info().project.use.baseURL}/#/`)
  expect(errors).toEqual([])
  expect(await idbAll(page, 'log')).toEqual([])
})

test('camera denied shows the message and Try again', async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    const w = window as unknown as { denied: boolean }
    w.denied = true
    navigator.mediaDevices.getUserMedia = (c) => (w.denied ? Promise.reject(new DOMException('denied', 'NotAllowedError')) : original(c))
  })
  await page.goto('/#/')
  await expect(message(page, NO_CAMERA)).toBeVisible()
  const tryAgain = page.getByRole('button', { name: 'Try again' })
  await expect(tryAgain).toBeFocused()
  await tryAgain.click()
  await expect(message(page, NO_CAMERA)).toBeVisible() // still denied
  await page.evaluate(() => ((window as unknown as { denied: boolean }).denied = false))
  await tryAgain.click()
  await expect(message(page, 'Card not recognized')).toBeVisible() // the camera works: it read the test card
})

test('a camera that stops in use shows the message, and Try again starts it', async ({ page }) => {
  await watchCamera(page, true)
  await page.goto('/#/')
  await expect(page.getByText('Ready to scan')).toBeVisible()
  await page.evaluate(() => {
    // what the browser does when a camera is unplugged or permission is withdrawn
    const track = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0]
    track.stop()
    track.dispatchEvent(new Event('ended'))
  })
  await expect(message(page, NO_CAMERA)).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Ready to scan')).toBeVisible()
})

test('a video that cannot play releases the camera, and Try again opens it once', async ({ page }) => {
  await watchCamera(page, true)
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'))
    Object.assign(window, { restorePlay: () => (HTMLMediaElement.prototype.play = play) })
  })
  await page.goto('/#/')
  await expect(message(page, NO_CAMERA)).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { streams: unknown[] }).streams.length)).toBe(1) // it did open
  await expect.poll(() => liveTracks(page)).toBe(0)
  await page.evaluate(() => void (window as unknown as { restorePlay: () => void }).restorePlay())
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Ready to scan')).toBeVisible()
  expect(await liveTracks(page)).toBe(1)
})

test('the camera is off while a PIN is asked', async ({ page }) => {
  await watchCamera(page)
  await registerWithTestCard(page)
  await scanToPin(page)
  await expect.poll(() => liveTracks(page)).toBe(0)
})

test('the camera is off after leaving the station, also when it was still starting', async ({ page }) => {
  await watchCamera(page, true)
  await page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia = async (c) => {
      await new Promise<void>((r) => Object.assign(window, { openCamera: r }))
      return open.call(navigator.mediaDevices, c)
    }
  })
  await page.goto('/#/')
  await expect(page.getByText('Starting camera...')).toBeVisible()
  await page.waitForFunction(() => 'openCamera' in window)
  await page.goto('/#/officer')
  await expect(heading(page, 'People')).toBeVisible()
  await page.evaluate(() => (window as unknown as { openCamera: () => void }).openCamera())
  await page.waitForFunction(() => (window as unknown as { streams: unknown[] }).streams.length === 1)
  await expect.poll(() => liveTracks(page)).toBe(0)
})

test('the camera is off while the page is hidden, and starts again after', async ({ page }) => {
  await watchCamera(page, true)
  await page.goto('/#/')
  await expect(page.getByText('Ready to scan')).toBeVisible()
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  await setHidden(true)
  await expect.poll(() => liveTracks(page)).toBe(0)
  await setHidden(false)
  await expect(page.getByText('Ready to scan')).toBeVisible()
  expect(await liveTracks(page)).toBe(1)
})

test('the corner guides are inside the camera picture, wide and tall', async ({ page }) => {
  await watchCamera(page, true)
  for (const size of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }]) {
    await page.setViewportSize(size)
    await page.goto('/#/')
    await expect(page.getByText('Ready to scan')).toBeVisible()
    const picture = (await page.locator('video').boundingBox())!
    const guides = (await page.locator('.frame').boundingBox())!
    expect(guides.width).toBeGreaterThan(300)
    expect(guides.y).toBeGreaterThan(picture.y)
    expect(guides.y + guides.height).toBeLessThan(picture.y + picture.height)
  }
})
