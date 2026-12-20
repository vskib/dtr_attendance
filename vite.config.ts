import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const empty = fileURLToPath(new URL('./src/empty.ts', import.meta.url))

export default defineConfig({
  // jsPDF can load these optional packages; this app never uses them, so they stay out of the build
  resolve: { alias: { canvg: empty, html2canvas: empty, dompurify: empty } },
  plugins: [
    react(),
    VitePWA({
      // a new version waits until the app and every other tab of this site are closed, then opened again (a reload is not enough), so it never reloads in the middle of a clock-in
      registerType: 'prompt',
      // the PDF chunk is a .js file, so it is precached with the rest; the limit leaves room for it (the default is 2 MiB)
      workbox: { globPatterns: ['**/*.{js,css,html,png,svg,woff2}'], maximumFileSizeToCacheInBytes: 3 * 1024 * 1024 },
      includeAssets: ['icon-192.png', 'icon-512.png', 'logo.png'],
      manifest: {
        name: 'Barangay Attendance',
        short_name: 'Attendance',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        theme_color: '#173428',
        background_color: '#f5f6f4',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
