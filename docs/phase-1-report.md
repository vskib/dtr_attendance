# Phase 1 report: Local core

For the owner and whoever runs the hall station. Next: the [duty schedule report](duty-schedule-report.md).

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
- Offline install: the app, the camera reader and the font are cached on the first visit. The app can be installed on the home screen. Updates wait until the app and every other tab of this site are closed and opened again. Reloading is not enough.
- The app asks the browser to keep its storage. The browser may refuse.
- Clock-ins are saved with strict durability: the browser is asked to write each one to the disk before confirming it. This makes losing a confirmed clock-in in a power cut much less likely. It was not tested with a real power cut.
- Cards have a color band and label by type: Official red, Staff blue, Tanod green, BHW purple, Other gray.
- Batch printing: tick people, confirm the list of names, and print new cards on A4 sheets, 10 to a page. Their old cards stop working, because the app keeps only a scrambled copy of each card's code and cannot reprint it.

## How to run it

See `README.md`: `npm install`, `npm run build`, `npm run preview`.

## Test commands

`npm test` (logic) and `npm run e2e` (browser, including a clock-in with the network off).

## Errors or unfinished work

Known limits:

- **No login.** Anyone at the device can open the Officer page and add people, unlock an account, reset a PIN and see the new one, or make a working card for anyone. So until phase 3, the 3-try limit and the records cannot be trusted for real use. The test "only the DTR officer unlocks" is deferred to phase 3. It is not passed.
- **Records are separate for each device, browser and web address.** People added on the laptop do not exist on an iPhone. People added on localhost or a Vercel preview address do not exist on the main address. A card works only where it was made, otherwise it says "Card not recognized". On an iPhone or iPad, the Safari tab and the Home Screen app also keep separate records.
- **The browser can delete the data** when space runs low. The app asks for permanent storage, but the browser may refuse. Safari may delete data after about a week without use if the app is not on the Home Screen. There is no backup in this version.
- **"Check records" covers only the attendance records.** It does not cover the people list or the officer's action log. It cannot detect a fully erased database, or records rebuilt by someone with full control of the device.
- No manual entry of a missed scan, and no export.
- Batch printing was tested only in an automated browser, not on real paper or in Edge. Two people with the same name and position get cards that look the same. If a QR code cannot be made during a batch, the old cards have already stopped working and the people must be ticked again.
- Tried by the owner on the laptop on Dec 20, 2026: its webcam read both the printed card and a phone photo of the QR. Still untested: the hall's own device, an iPhone or tablet, printing from iOS, the printed size, and Vercel.
- `npm audit` shows 4 moderate findings, all in build-only tools (not in the app that runs at the hall).
- Open questions for the owner: how half days are recorded, what to do when the noon scan is missed, and night duty that crosses midnight.

## Did the tests pass

Final run (Dec 20, 2026):

```
 Test Files  7 passed (7)
      Tests  73 passed (73)

  76 passed (31.5s)
```

The first is `npm test`, the second `npm run e2e`. `npm run build` is clean. A search of the normal build for `window.__core` (the test-only hook) finds nothing; one e2e test checks this.
