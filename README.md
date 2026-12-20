# Barangay Attendance (QR card + PIN)

**This is a test version.** It has no officer login, so it is not for real records. Records stay in the browser of the device that made them. Clearing browser data deletes them.

What it does now (phase 1): add people, print their QR cards, scan a card with the camera, enter a PIN, and record the clock-in. It works with no internet after the first visit.

## Install and run

You need Node.js. In this folder:

```
npm install
npm run build
npm run preview
```

Open the address that `preview` prints (usually http://localhost:4173) in Chrome or Edge.

## Try it with a real card

1. `npm run build`, then `npm run preview`.
2. Open the address in Chrome or Edge on this computer.
3. Go to **Officer** and add a made-up person (not a real employee).
4. Print the card at **100% scale**. The printed card should measure 85.6 x 54 mm.
5. Go back to the station and scan the card. Enter the temporary PIN shown when the card was made, then choose a new PIN.

## Test

```
npm test        # logic tests
npm run e2e     # browser tests (starts its own server; needs Playwright's Chromium)
```

## Updates

When a new version is deployed, the station keeps running the old one until the app is fully closed and opened again. There is no update button. This way an update never interrupts a clock-in.

## Deploy on Vercel

Import the GitHub repository in Vercel and use:

- Framework preset: **Vite**
- Build command: `npm run build`
- Output directory: `dist`
- Environment variables: none

`vercel.json` only stops the browser from keeping old copies of `sw.js` and the manifest.
