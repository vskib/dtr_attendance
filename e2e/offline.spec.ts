import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { heading, message, registerWithTestCard, scanToPin, startAt8am, tapPin } from './helpers'

test('after the first visit, the app reloads offline and records a clock-in by camera', async ({ page, context }) => {
  await startAt8am(page)
  const tempPin = await registerWithTestCard(page)
  await page.goto('/#/')
  await expect(page.getByText('Ready to scan').or(heading(page, 'Enter your PIN'))).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)

  // the app, its camera reader and its font must all be in the cache by now
  const cached = await page.evaluate(async () => {
    const names = await caches.keys()
    const urls: string[] = []
    for (const name of names) urls.push(...(await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname))
    return urls
  })
  expect(cached.some((u) => u.endsWith('.woff2'))).toBe(true)
  expect(cached.some((u) => u.endsWith('.css'))).toBe(true)
  expect(cached.some((u) => /\/icon-192\.png$/.test(u))).toBe(true)

  await context.setOffline(true)
  const fromCache: string[] = []
  const failed: string[] = []
  page.on('response', (r) => {
    if (r.fromServiceWorker()) fromCache.push(new URL(r.url()).pathname)
  })
  page.on('requestfailed', (r) => failed.push(r.url()))
  await page.reload()

  // scanning works offline, not only the page
  await scanToPin(page)
  await expect(page.getByText('Maria Santos')).toBeVisible()
  await tapPin(page, tempPin)
  await expect(heading(page, 'Choose a new PIN')).toBeVisible()
  await tapPin(page, '2468' === tempPin ? '1357' : '2468')
  await expect(heading(page, 'Enter the new PIN again')).toBeVisible()
  await tapPin(page, '2468' === tempPin ? '1357' : '2468')
  await expect(message(page, /^Maria Santos: AM arrival \d{1,2}:\d\d [AP]M$/)).toBeVisible()

  expect(fromCache.some((u) => u.endsWith('.woff2'))).toBe(true)
  expect(failed).toEqual([])
})

test('a normal build does not expose window.__core', async () => {
  const out = mkdtempSync(join(tmpdir(), 'dtr-normal-build-'))
  try {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', out, '--emptyOutDir'], { stdio: 'pipe' })
    const files: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.(js|html)$/.test(name)) files.push(path)
      }
    }
    walk(out)
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter((f) => readFileSync(f, 'utf8').includes('__core'))).toEqual([])
    expect(files.some((f) => f.endsWith('sw.js'))).toBe(true) // the service worker is in the normal build too
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})
