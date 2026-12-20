# Phase 1 report: Local core

For the owner and whoever runs the hall station.

## Files created or changed

- Logic: `src/core/` (database, Philippine time, hash chain, people and cards, PINs, clock-in rules).
- Screens: `src/ui/` (Station: scan and PIN; Officer: people, card printing, record check).
- Offline install: `vite.config.ts`, `index.html`, `public/icon-192.png`, `public/icon-512.png`, `vercel.json`.
- Tests: `tests/` (logic) and `e2e/` (browser, including the fake camera and the offline test).
- Docs: `README.md`, this report, and the "Decided by the owner" list added to the design spec.

## What was implemented

- People, QR cards (token stored only as a hash), PINs with lockout.
- Scan the card, enter the PIN, the clock-in is saved in the next free slot of the day. New people choose their own PIN on first use.
- Append-only log with a hash chain; "Check records" finds a changed or deleted entry.
- Philippine time (UTC+8) always.
- Offline install: the app, the camera reader and the font are cached on the first visit. The app can be installed on the home screen. Updates wait until the app is fully closed and opened.

## How to run it

See `README.md`: `npm install`, `npm run build`, `npm run preview`.

## Test commands

`npm test` (logic) and `npm run e2e` (browser, including a clock-in with the network off).

## Errors or unfinished work

Known limits:

- **No officer login.** Anyone who opens `#/officer` can add people. The test "only the DTR officer unlocks" is deferred to phase 3. It is not passed.
- No manual entry of a missed scan, and no backup or export. Records live only in this browser; clearing browser data deletes them.
- Not tested on the station device, with a real camera, or with a real printer. Camera tests use Chromium's fake camera.
- `npm audit` shows 4 moderate findings, all in build-only tools (not in the app that runs at the hall).
- Open questions for the owner: how half days are recorded, what to do when the noon scan is missed, and night duty that crosses midnight.

## Did the tests pass

Final run (Dec 20, 2026):

```
 Test Files  7 passed (7)
      Tests  70 passed (70)

  53 passed (26.0s)
```

The first is `npm test`, the second `npm run e2e`. `npm run build` is clean. A search of the normal build for `window.__core` (the test-only hook) finds nothing; one e2e test checks this.
