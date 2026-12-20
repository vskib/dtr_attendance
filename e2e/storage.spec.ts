import { expect, test, type Page } from '@playwright/test'
import { heading } from './helpers'

declare global {
  interface Window {
    __persistCalls: number
  }
}

async function opens(page: Page) {
  await page.goto('/#/')
  await expect(page.getByText('Barangay Attendance').first()).toBeVisible()
  await expect(page.getByText('Ready to scan').or(page.getByText('Starting camera...')).or(heading(page, 'Enter your PIN'))).toBeVisible()
}

test('asks the browser to keep its storage once at startup', async ({ page }) => {
  await page.addInitScript(() => {
    window.__persistCalls = 0
    Object.defineProperty(navigator.storage, 'persist', {
      configurable: true,
      value: () => {
        window.__persistCalls++
        return Promise.resolve(true)
      },
    })
  })
  await opens(page)
  expect(await page.evaluate(() => window.__persistCalls)).toBe(1)
})

test('still opens when the browser refuses or throws', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'persist', { configurable: true, value: () => Promise.reject(new Error('no')) })
  })
  await opens(page)
})

test('still opens when persist is missing', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'persist', { configurable: true, value: undefined })
  })
  await opens(page)
})

test('still opens when navigator.storage is missing', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined })
  })
  await opens(page)
})
