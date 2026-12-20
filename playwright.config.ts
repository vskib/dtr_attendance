import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { CARD_VIDEO, OTHER_QR_VIDEO } from './e2e/qr-video'

// another checkout may be testing on the default port
const PORT = process.env.E2E_PORT ?? '4173'
const ORIGIN = `http://localhost:${PORT}`

/** Chromium plays one video as its camera for the whole launch, so each video needs its own project. */
const camera = (video: string) => ({
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${resolve(video)}`,
    ],
  },
})

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/qr-video.ts',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: ORIGIN,
    timezoneId: 'America/New_York',
  },
  projects: [
    { name: 'card', grepInvert: /@other-qr/, use: camera(CARD_VIDEO) },
    { name: 'other-qr', grep: /@other-qr/, use: camera(OTHER_QR_VIDEO) },
  ],
  webServer: {
    // a separate folder, so the test build (with window.__core) can never be taken for the real one in dist
    command: `npm run build -- --mode e2e --outDir dist-e2e && npm run preview -- --outDir dist-e2e --port ${PORT} --strictPort`,
    url: ORIGIN,
    reuseExistingServer: false,
    timeout: 180_000,
  },
})
