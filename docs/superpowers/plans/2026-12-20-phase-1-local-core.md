# Phase 1: Local Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A station app that registers people, issues QR cards and temporary PINs, and records clock-ins from card plus PIN into a tamper-evident log, fully on the device and offline.

**Architecture:** `src/core` holds all rules as plain async functions that take the database and the current time, with no React. `src/ui` is a thin React layer with two views, Station and Officer. Every log write goes through one function, `appendEntry`, which is the only code that touches the chain.

**Tech Stack:** TypeScript, React, Vite, vite-plugin-pwa, Dexie, qr-scanner, qrcode, WebCrypto, Vitest, fake-indexeddb, Playwright.

**Spec:** [2026-12-20-barangay-qr-dtr-design.md](../specs/2026-12-20-barangay-qr-dtr-design.md)

## Global Constraints

- Exact versions (`npm i -E`): react 19.3.1, react-dom 19.3.1, dexie 4.4.7, qr-scanner 1.4.2, qrcode 1.5.4. Dev: vite 8.4.4, @vitejs/plugin-react 6.3.1, vite-plugin-pwa 2.0.0, workbox-build 7.4.1, workbox-window 7.4.1, typescript 7.1.2, vitest 5.1.2, fake-indexeddb 6.2.9, @playwright/test 1.66.1, @types/react 19.3.4, @types/react-dom 19.3.0, @types/qrcode 1.5.6, @types/node 26.6.12.
- Package name is `barangay-dtr` (the folder name has a space). TypeScript `strict` is on.
- PIN: exactly 4 digits. The 3rd wrong PIN in a row locks. A correct PIN resets the count.
- Slots fill in order `am_in`, `am_out`, `pm_in`, `pm_out`. A fifth scan is rejected. A repeat within 1 minute (0 to 59,999 ms after that person's last entry) is ignored.
- Dates and displayed times use a fixed UTC+8 offset, never the device time zone.
- The hash input is exactly the spec's "Fixed hash format".
- Raw tokens and raw PINs are never written to the database, the audit log or the console.
- Never await WebCrypto inside a Dexie transaction: IndexedDB commits early. Compute first, then re-check inside the transaction.
- No network requests at runtime other than loading the app's own files.
- **Not in this phase:** officer login, manual entries, DTR, Supabase, export, clock-change flag. The Officer view has no login until phase 3 and must say so on screen. Phase 1 is for testing, not for real use at the hall.

## Review Focus

1. Someone walks away at the PIN screen: after 30 seconds it returns to the scanner and nothing is saved (Task 6).
2. A double tap, or a second open tab, submits the same clock-in twice: exactly one entry is saved and the chain stays valid (Task 4).
3. An unrelated QR code (an e-wallet or a web link) is scanned: "Card not recognized", and scanning continues (Tasks 4 and 6).
4. The device clock jumps backwards: the person can still clock in and is not stuck behind the 1-minute rule (Task 4).
5. The camera is denied or missing: a clear message with a Try again button, not a blank screen (Task 6).

## File Structure

| File | Responsibility |
|---|---|
| `src/core/db.ts` | Types, Dexie schema, device ID, append-only guards |
| `src/core/time.ts` | Philippine date and time formatting |
| `src/core/chain.ts` | Hash format, append, verify |
| `src/core/pin.ts` | PIN hashing, checking, lockout |
| `src/core/people.ts` | Register, reissue card, reset PIN, unlock, list |
| `src/core/attendance.ts` | Card lookup and clock-in rules |
| `src/ui/App.tsx`, `src/ui/app.css`, `src/main.tsx` | Shell and view switch |
| `src/ui/Station.tsx`, `CameraScanner.tsx`, `PinPad.tsx` | Clock-in screens |
| `src/ui/Officer.tsx`, `CardPrint.tsx` | Officer screens and printable card |
| `tests/*.test.ts`, `e2e/*.spec.ts`, `e2e/qr-video.ts` | Unit tests, browser tests, fake camera video |

---

### Task 1: Project, database and Philippine time

**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/main.tsx`, `src/ui/App.tsx`, `src/core/db.ts`, `src/core/time.ts`. Test: `tests/time.test.ts`, `tests/db.test.ts`.

**Interfaces, produces:**

```ts
// db.ts
export type PersonType = 'official' | 'staff' | 'tanod' | 'bhw' | 'other'
export type Slot = 'am_in' | 'am_out' | 'pm_in' | 'pm_out'
export const SLOTS: readonly Slot[]
export interface Person { id: string; name: string; position: string; personType: PersonType; createdAtUtc: string }
export interface Card { id: string; personId: string; tokenHash: string; issuedAtUtc: string; revokedAtUtc: string | null }
export interface Credential { personId: string; salt: string; hash: string; iterations: number; mustChange: boolean; failedAttempts: number; lockedAtUtc: string | null } // salt, hash: hex
export interface LogEntry { v: 1; seq: number; id: string; personId: string; type: 'scan' | 'manual'; slot: Slot; atUtc: string; localDate: string; deviceId: string; replaces: string | null; prevHash: string; hash: string }
export type AuditAction = 'person_registered' | 'card_reissued' | 'pin_reset' | 'pin_changed' | 'unlocked' | 'locked_out'
export interface AuditRow { seq?: number; atUtc: string; actor: string; action: AuditAction; personId: string; reason: string }
export interface LogHead { seq: number; hash: string }
export class AppDb extends Dexie { people; cards; credentials; log; audit; meta } // typed EntityTables
export function openDb(name?: string): AppDb            // default name 'barangay-dtr'
export function getDeviceId(db: AppDb): Promise<string> // created once, in meta
// time.ts
export function toLocalDate(d: Date): string     // '2026-12-21'
export function formatLocalTime(d: Date): string // '8:03 AM'
```

Dexie version 1 stores: `people: 'id, name'`, `cards: 'id, &tokenHash, personId'`, `credentials: 'personId'`, `log: 'seq, &id, personId, [personId+localDate]'`, `audit: '++seq, personId'`, `meta: 'key'` (rows `{ key, value }`; keys `deviceId` and `logHead`).

- [ ] **Step 1: Set up the project.** Install the versions above. Scripts: `dev`, `build` (`tsc --noEmit && vite build`), `preview`, `test` (`vitest run`), `e2e` (`playwright test`). `.gitignore`: `node_modules`, `dist`, `test-results`, `playwright-report`, `e2e/*.y4m`. Vitest uses the node environment, includes `tests/**/*.test.ts`, loads `fake-indexeddb/auto` as a setup file, and sets `TZ` to `America/New_York`, so any use of the device time zone fails the tests. Set `testTimeout` to 30,000 ms, because real PIN hashing is slow on purpose.
- [ ] **Step 2: Write the failing tests.**

```ts
// time.test.ts
test('uses Philippine time whatever the device zone is', () => {
  // Guard: on a PC in the Philippines this test proves nothing unless the override took effect.
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/New_York')
  expect(toLocalDate(new Date('2026-12-20T15:59:59.999Z'))).toBe('2026-12-20')
  expect(toLocalDate(new Date('2026-12-20T16:00:00.000Z'))).toBe('2026-12-21')
  expect(toLocalDate(new Date('2026-12-31T16:00:00.000Z'))).toBe('2027-01-01')
  expect(formatLocalTime(new Date('2026-12-21T00:03:00.000Z'))).toBe('8:03 AM')
  expect(formatLocalTime(new Date('2026-12-20T16:05:00.000Z'))).toBe('12:05 AM')
  expect(formatLocalTime(new Date('2026-12-21T04:00:00.000Z'))).toBe('12:00 PM')
})
// db.test.ts
test('device ID is created once', async () => { expect(await getDeviceId(db)).toBe(await getDeviceId(db)) })
test('log and audit rows cannot be updated or deleted through the app database', async () => {
  // after adding one log row and one audit row
  await expect(db.log.update(1, { slot: 'pm_out' })).rejects.toThrow(/append-only/)
  await expect(db.log.delete(1)).rejects.toThrow(/append-only/)
  await expect(db.audit.delete(1)).rejects.toThrow(/append-only/)
})
```

- [ ] **Step 3:** Run `npm test`. Expected: FAIL, modules missing.
- [ ] **Step 4: Implement** `time.ts` (add 8 hours to the timestamp, then read UTC fields) and `db.ts` (guards are Dexie `updating` and `deleting` hooks that throw `Error('append-only')`). `App.tsx` shows only the app name for now.
- [ ] **Step 5:** Run `npm test` and `npm run build`. Expected: both pass.
- [ ] **Step 6:** Commit: `feat: project setup, local database and Philippine time`.

### Task 2: Append-only log and hash chain

**Files:** Create `src/core/chain.ts`. Test: `tests/chain.test.ts`.

**Interfaces**
- Consumes: Task 1 types, `getDeviceId`, `toLocalDate`.
- Produces:

```ts
export const GENESIS_HASH: string // 64 zeros
export function sha256Hex(text: string): Promise<string>
export function canonicalEntry(e: Omit<LogEntry, 'hash'>): string
export interface EntryDraft { personId: string; type: 'scan' | 'manual'; slot: Slot; at: Date; replaces: string | null }
/** decide() is called again if another write lands first; null means write nothing. */
export function appendEntry(db: AppDb, decide: () => Promise<EntryDraft | null>): Promise<LogEntry | null>
export type ChainResult = { ok: true; count: number } | { ok: false; seq: number } // seq = first bad position
export function verifyChain(entries: LogEntry[], head: LogHead | null): Promise<ChainResult> // entries in seq order
export function verifyDbChain(db: AppDb): Promise<ChainResult>
```

- [ ] **Step 1: Write the failing tests.** Tamper through the raw IndexedDB handle (`db.backendDB()`), since the app database refuses.

```ts
test('hash format is fixed', async () => {
  const text = canonicalEntry({ v: 1, seq: 1, id: '11111111-1111-4111-8111-111111111111',
    personId: '22222222-2222-4222-8222-222222222222', type: 'scan', slot: 'am_in',
    atUtc: '2026-12-21T00:03:00.000Z', localDate: '2026-12-21',
    deviceId: '33333333-3333-4333-8333-333333333333', replaces: null, prevHash: GENESIS_HASH })
  expect(await sha256Hex(text)).toBe('e22bb003ad48b5678fec7f5ed92a01f8ecb0df59ee6407f154b758bc24edaf90')
})
// The rest start from 3 appended entries.
test('intact chain verifies')               // { ok: true, count: 3 }; entry 2's prevHash is entry 1's hash
test('changed past entry is detected')      // change entry 2's atUtc -> { ok: false, seq: 2 }
test('deleted past entry is detected')      // delete entry 2 -> { ok: false, seq: 2 }
test('deleted newest entry is detected')    // delete entry 3 -> { ok: false, seq: 3 }
test('10 appends at once give seq 1..10 and a valid chain') // Promise.all
test('decide returning null writes nothing')
test('if saving the head fails, the entry is not saved either') // make db.meta.put reject once; log count unchanged
test('empty log verifies as ok with count 0')
```

- [ ] **Step 2:** Run `npm test -- chain`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement `chain.ts`.** The order inside `appendEntry` matters:
  1. Read `logHead`, and only then call `decide()`.
  2. Build and hash the entry, outside any transaction.
  3. In one read-write transaction on `log` and `meta`, re-read the head. If it changed, write nothing and go back to 1. Otherwise `log.add` the entry and `meta.put` the new head.

  Loop until it succeeds or `decide()` returns null. A changed head means another write succeeded, so the loop always makes progress.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: append-only log with hash chain`.

### Task 3: People, cards, PINs and lockout

**Files:** Create `src/core/pin.ts`, `src/core/people.ts`. Test: `tests/pin.test.ts`, `tests/people.test.ts`.

**Interfaces**
- Consumes: Task 1 types, `sha256Hex`.
- Produces:

```ts
// pin.ts
export const PIN_ITERATIONS = 600_000 // stored per credential, so it can change after phase 5 measurement
export function isValidPin(pin: string): boolean // /^\d{4}$/
export function randomTempPin(): string          // crypto.getRandomValues, without modulo bias
export function makeCredential(personId: string, pin: string, mustChange: boolean): Promise<Credential>
export type PinResult = { kind: 'ok'; mustChange: boolean } | { kind: 'wrong'; attemptsLeft: number } | { kind: 'locked' }
export function checkPin(db: AppDb, personId: string, pin: string, now: Date): Promise<PinResult>
export function changePin(db: AppDb, personId: string, newPin: string, now: Date): Promise<void> // mustChange becomes false
// people.ts
export const UNVERIFIED_OFFICER = 'officer (not signed in)' // audit actor until phase 3
export function registerPerson(db: AppDb, input: { name: string; position: string; personType: PersonType }, now: Date): Promise<{ person: Person; token: string; tempPin: string }>
export function reissueCard(db: AppDb, personId: string, reason: string, now: Date): Promise<{ token: string }>
export function resetPin(db: AppDb, personId: string, reason: string, now: Date): Promise<{ tempPin: string }>
export function unlock(db: AppDb, personId: string, reason: string, now: Date): Promise<void>
export function listPeople(db: AppDb): Promise<{ person: Person; locked: boolean }[]> // by name
```

Token: 16 random bytes as base64url, 22 characters. Salt: 16 random bytes.

- [ ] **Step 1: Write the failing tests.**

```ts
// pin.test.ts
test('third wrong PIN locks, and the right PIN is then refused', async () => {
  expect(await checkPin(db, id, wrong, now)).toEqual({ kind: 'wrong', attemptsLeft: 2 })
  expect(await checkPin(db, id, wrong, now)).toEqual({ kind: 'wrong', attemptsLeft: 1 })
  expect(await checkPin(db, id, wrong, now)).toEqual({ kind: 'locked' })
  expect(await checkPin(db, id, right, now)).toEqual({ kind: 'locked' })
  // exactly one 'locked_out' audit row, actor 'system'
})
test('wrong attempts survive closing and reopening the database')
test('3 wrong PINs submitted at once still lock')    // Promise.all
test('a correct PIN resets the count')               // wrong, wrong, right, then wrong -> attemptsLeft 2
test('two people with the same PIN have different salts and hashes')
// people.test.ts
test('stores neither the raw token nor the raw temporary PIN') // dump every table as JSON: no token; no field equals tempPin
test('token is 22 base64url characters; new credential has mustChange true')
test('name and position are trimmed; a blank one is rejected and nothing is saved')
test('two people with the same name can both be registered')
test('reissue revokes the old card and leaves exactly one active card')
test('unlock keeps the PIN; resetPin clears the lock, sets mustChange, and the old PIN fails')
test('reissue, reset and unlock reject a blank reason, and record actor, time and reason in audit')
```

- [ ] **Step 2:** Run `npm test -- pin people`. Expected: FAIL, modules missing.
- [ ] **Step 3: Implement.** In `checkPin`, derive the hash outside the transaction. Then, in one transaction on `credentials` and `audit`, re-read the credential, check the lock first, start over if its `hash` has changed, and update the count, the lock and the audit row together. Each `people.ts` action writes its data and its audit row in one transaction.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: people, cards, PINs and lockout`.

### Task 4: Clock-in rules

**Files:** Create `src/core/attendance.ts`. Test: `tests/attendance.test.ts`.

**Interfaces**
- Consumes: `appendEntry`, `sha256Hex`, `checkPin`, `changePin`, `isValidPin`, Task 1 types.
- Produces:

```ts
export type Refusal =
  | { kind: 'unknownCard' } | { kind: 'revokedCard' }
  | { kind: 'locked'; person: Person } | { kind: 'tooSoon'; person: Person } | { kind: 'dayFull'; person: Person }
export function identifyCard(db: AppDb, token: string, now: Date): Promise<Refusal | { kind: 'askPin'; person: Person }>
export type ClockResult = Refusal
  | { kind: 'wrongPin'; attemptsLeft: number }
  | { kind: 'mustChangePin' } | { kind: 'badNewPin' }
  | { kind: 'recorded'; person: Person; slot: Slot; atUtc: string }
/** There is no way to clock in without a card token and a PIN. */
export function clockIn(db: AppDb, input: { token: string; pin: string; newPin?: string }, now: () => Date): Promise<ClockResult>
```

- [ ] **Step 1: Write the failing tests.**

```ts
test('four scans fill am_in, am_out, pm_in, pm_out; a fifth gives dayFull and saves nothing')
test('slots start again at am_in on the next Philippine date') // 15:59Z, then 16:01Z
test('repeat at 59,999 ms is tooSoon; at 60,000 ms it records')
test('a clock set back 2 hours still records')                 // Review Focus 4
test('same clock-in submitted twice at once saves one entry and the chain verifies') // Review Focus 2: one 'recorded', one 'tooSoon'
test('unknown token, a web link and empty text give unknownCard') // Review Focus 3
test('a reissued person\'s old card gives revokedCard, even with the right PIN')
test('a locked person is refused at identifyCard, before the PIN')
test('wrong PIN saves no entry')
test('temporary PIN: gives mustChangePin with no entry; with a valid newPin it records and the new PIN works next time')
test('newPin equal to the temporary PIN, or not 4 digits, gives badNewPin with no entry')
```

- [ ] **Step 2:** Run `npm test -- attendance`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement.** `clockIn` runs `identifyCard` again, then `checkPin`, then the PIN change if needed, then `appendEntry`. Read `now()` and work out tooSoon, dayFull and the slot inside `decide`, so a retry uses fresh data. "Last entry" means the person's highest `seq`. The slot is the first one that person has not used on that local date.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: clock-in rules`.

### Task 5: Officer view and printable card

**Files:** Create `src/ui/Officer.tsx`, `src/ui/CardPrint.tsx`, `src/ui/app.css`, `playwright.config.ts`, `e2e/officer.spec.ts`. Modify `src/ui/App.tsx`.

**Interfaces**
- Consumes: all of `people.ts`, `verifyDbChain`.
- Produces: `App` shows Station at `#/` and Officer at `#/officer`, with one `AppDb` passed as a `db` prop. `CardPrint({ person, token, tempPin }: { person: Person; token: string; tempPin?: string })`.

Screen rules:
- A notice stays at the top: "Test version: this page has no login yet. Do not use it for real records."
- Add-person form: Name, Position, Type (Official, Staff, Tanod, BHW, Other).
- People list with a search by name. Each row shows position, type and "Locked" if locked, with buttons New card, Reset PIN, and Unlock (only if locked). Each button asks for a reason before it acts.
- After registering or issuing a card, show the QR card with Print and Done. The printed card has the name, position and QR. The temporary PIN is shown on screen with "Shown once. Tell it to the employee privately." and is hidden in print.
- "Check records" button: "All N records are intact" or "Problem found at record N".

- [ ] **Step 1: Write the failing browser tests.** Playwright runs Chromium against `npm run build && npm run preview` on port 4173, with `use.timezoneId` set to `America/New_York`. Install the browser with `npx playwright install chromium`.

```ts
test('registering shows a QR card and a 4-digit temporary PIN, and the person is listed')
test('in print view the QR is visible and the temporary PIN is hidden') // page.emulateMedia({ media: 'print' })
test('New card and Reset PIN do nothing without a reason')
test('a blank name shows an error and adds nobody')
test('two people with the same name show their positions in the list')
test('Check records on an empty log says "All 0 records are intact"')
```

- [ ] **Step 2:** Run `npm run e2e`. Expected: FAIL.
- [ ] **Step 3: Implement** the two components and the view switch. Use labelled inputs and real buttons. Text contrast is at least 4.5:1.
- [ ] **Step 4:** Run `npm run e2e`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: officer view and printable QR card`.

### Task 6: Station view

**Files:** Create `src/ui/Station.tsx`, `src/ui/CameraScanner.tsx`, `src/ui/PinPad.tsx`, `e2e/qr-video.ts`, `e2e/station.spec.ts`. Modify `src/ui/App.tsx`, `playwright.config.ts`.

**Interfaces**
- Consumes: `identifyCard`, `clockIn`, `formatLocalTime`.
- Produces: `CameraScanner({ active, onToken }: { active: boolean; onToken: (text: string) => void })`, `PinPad({ title, onSubmit, onCancel }: { title: string; onSubmit: (pin: string) => void; onCancel: () => void })`, and for tests `writeQrVideo(text: string, path: string): Promise<void>` (a 640x480 Y4M file showing the QR).

Screen rules:
- Flow: scanning, PIN, message for 4 seconds, scanning. The camera ignores codes unless the screen is in the scanning state.
- The PIN screen shows the person's name, hides the digits, submits on the 4th digit, accepts taps and number keys, and has Cancel. It ignores input while a submission is running. After 30 seconds without input it returns to scanning.
- First use: ask for a new PIN twice. If the two differ, ask again.
- Messages:
  - recorded: "{name}: {AM arrival | AM departure | PM arrival | PM departure} {8:03 AM}"
  - unknownCard: "Card not recognized"
  - revokedCard: "This card is no longer active. See the DTR officer."
  - locked: "Locked after 3 wrong PINs. See the DTR officer."
  - tooSoon: "Already recorded. Wait 1 minute before scanning again."
  - dayFull: "All 4 times for today are already recorded."
  - wrongPin: "Wrong PIN. {n} tries left." ("1 try left." for one). Stay on the PIN screen.
  - badNewPin: "Choose a different 4-digit PIN."
  - no camera: "Camera not available. Allow camera access, then try again." with a Try again button
  - save failed (any thrown error): "Not recorded. Please try again."

- [ ] **Step 1: Write the failing browser tests.** Launch Chromium with `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=<file>`. The video is fixed per browser launch, so use two Playwright projects, each with its own `launchOptions.args`: `card` (a fixed token) and `other-qr` (`https://example.com`, running only the unrelated-QR test). Playwright's `globalSetup` writes both files with `writeQrVideo`. The video loops, so the card is read again as soon as scanning resumes: after a recorded entry, expect "Already recorded" next, not an idle scanner. Camera-denied makes `getUserMedia` reject through `page.addInitScript`. Register the person through the Officer view, then set that card's `tokenHash` to the fixed token's hash through raw IndexedDB.

```ts
test('scan, temporary PIN, new PIN twice: shows name, "AM arrival" and the time; Check records says 1 record')
test('three wrong PINs lock; after a reload the card is still refused; after Unlock it works')
test('30 seconds without input returns to scanning and saves nothing') // page.clock; Review Focus 1
test('an unrelated QR code shows "Card not recognized", and the app keeps running') // Review Focus 3, project other-qr
test('camera denied shows the message and Try again')          // Review Focus 5
test('8 clock-ins submitted together in a real browser keep a valid chain') // 8 people; the early-commit risk needs real IndexedDB
```

  For the last test, expose the core functions on `window.__core` only when `import.meta.env.MODE === 'e2e'`, and have Playwright build with `vite build --mode e2e`.
- [ ] **Step 2:** Run `npm run e2e`. Expected: the station tests FAIL.
- [ ] **Step 3: Implement.** `CameraScanner` starts and stops `qr-scanner` with `active` and destroys it on unmount. Keys are at least 64 px, and messages use `role="status"`.
- [ ] **Step 4:** Run `npm test` and `npm run e2e`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: station scan and PIN screens`.

### Task 7: Offline install and phase report

**Files:** Modify `vite.config.ts`, `index.html`. Create `public/icon-192.png`, `public/icon-512.png`, `e2e/offline.spec.ts`, `README.md`, `docs/phase-1-report.md`.

- [ ] **Step 1: Write the failing tests.**

```ts
test('after the first visit, the app reloads offline and records a clock-in by camera') // project card: wait for the service worker, context.setOffline(true), reload, full clock-in
test('a normal build does not expose window.__core') // build without --mode e2e, search dist for "__core"
```

- [ ] **Step 2:** Run `npm run e2e`. Expected: the offline test FAILS.
- [ ] **Step 3: Implement.** Use `vite-plugin-pwa` with `registerType: 'prompt'`, so an update never reloads the station in the middle of a clock-in. Precache js, css, html and png, including the qr-scanner worker. Manifest: name "Barangay Attendance", `display: 'standalone'`. The icons are a plain original mark, not a government seal.
- [ ] **Step 4:** Run `npm run build`, `npm test` and `npm run e2e`. Expected: all PASS.
- [ ] **Step 5: Write the README** (install, run, test) **and the phase report** with the spec's headings: files, what was implemented, how to run it, test commands, errors or unfinished work, and whether the tests passed, with the actual output. List the known limits: no officer login (so the spec's test "only the DTR officer unlocks" is deferred to phase 3, not passed), no manual entry, no backup, and not tested on the station device.
- [ ] **Step 6:** Commit: `feat: offline install and phase 1 report`. Stop here. Phase 2 starts only after the owner approves.
