# Barangay QR attendance and DTR system: design

Dec 20, 2026 · kiib

Transcribed from the owner's design PDF. The last section, "Builder additions", is the only part that was not in the PDF.

## Intent and why

A rural barangay hall records staff attendance with a QR card plus a PIN, and the system fills in a printable DTR (CSC Form 48) from those records, so nobody writes it by hand. The records must be hard to change quietly, and the system must keep working when the hall has no internet.

## Goals, non-goals, anti-goals

**Goals**

- Clock in or out in two steps: scan the QR card, then enter a PIN.
- Work fully offline at the hall.
- Print any month's DTR in the Form 48 layout, with undertime computed from the records.
- Log every correction with who made it, when, and why.
- Keep the records safe if the hall device is lost, through a Supabase copy and file exports.
- Let the DTR officer mark leave, holidays and field duty on the DTR.

**Non-goals**

- Payroll, leave balances, or leave approval workflows.
- Employee phones, apps or accounts.
- More than one scanning station in the first version.
- Face, photo or GPS capture.

**Anti-goals (a failure even if the app runs)**

- A record that can be changed without leaving a trace.
- A lost or shared QR card clocking someone in without the PIN.
- Staff marked absent because of a forgotten card or a dead battery, with no way to fix it.
- An app that stops working when the internet drops.

## Constraints

- The hall has unreliable or no internet, so every clock-in is saved on the device first.
- One station device at the hall (tablet or laptop) with a working camera.
- The camera needs HTTPS, so the app is hosted once and installed as a PWA. After that it runs offline.
- Employees need no phone, login or install.
- Time is Philippine time (UTC+8, no daylight saving).
- Employee records are personal data under the Data Privacy Act: limit access, use the nearest Supabase region (Singapore), and let the barangay set a retention period.
- Which people get DTRs is not settled. Each person has a type (official, staff, tanod, BHW and so on), and printing a DTR for a type is a setting.

## Approaches considered and the one chosen

The chosen approach is a local-first PWA at the hall that also syncs to Supabase whenever it has internet. It was built up from option A, with the Supabase copy added at the request of the project owner.

| Option | How it works | Trade-off | Decision |
|---|---|---|---|
| A. Device only | All records live in the browser database on the hall device, with manual file exports | No server and no cost, but the device holds the only copy between exports | Built first as phase 1 |
| B. Device plus Supabase sync | The device writes first, then uploads new records to Supabase Postgres when online | Safe backup, server-side checks, and a path to viewing DTRs from other devices. Adds a sync module and a hosted database | **Chosen** |
| C. Device plus Google Drive backup | Same as A, with the monthly export saved to Drive | Simple off-device backup, but depends on a Google account signed in at the hall | Not chosen |

## Roles and who does what

Only two roles log in. Employees, including kagawads, use the hall station with their card and PIN and install nothing.

| Role | Who | Can do | Logs in |
|---|---|---|---|
| DTR officer | The secretary, or whoever the punong barangay assigns | Register people, issue and reprint QR cards, reset PINs, unlock accounts, enter manual corrections with a reason, mark leave, holidays and field duty, generate and print DTRs | Yes, with Supabase Auth |
| Approver | The punong barangay | Approve or reject manual corrections, verify and approve DTRs, assign the DTR officer role | Yes, with Supabase Auth |
| Employee | Everyone else who is tracked | Scan the card and enter a PIN at the station | No |

- The DTR officer role can be moved to another person without any code change.
- In a very small barangay one person may hold both roles. The system still records who did each action.
- Every correction, PIN reset, unlock and reprint is written to an audit log with who, when and why.

## Clock-in flow

A clock-in needs both the card and the PIN, and it is saved on the device before anything else happens.

1. The employee holds the card to the station camera, and the station reads the QR token.
2. The station shows the person's name and asks for the 4-digit PIN.
3. On a correct PIN the entry is saved with the time, and the screen shows the name and time.
4. After 3 wrong PINs the account locks. The DTR officer unlocks it in person, and the lockout is logged.

**Registration and card care**

- The DTR officer adds a person (name, position, person type). The system makes a random token, prints the QR card, and issues a temporary PIN. The employee must change the PIN on first use, so nobody else knows it.
- A lost card is revoked and a new token is issued. The QR holds only the random token, never a name or a number.
- A forgotten card or PIN: the DTR officer looks the person up by name and enters the time manually with a reason, or resets the PIN.
- A missed scan-out follows the same manual path. Manual entries are marked on the DTR and the approver reviews them.

**Rules decided by the designer, open to change**

- The first scan of the day fills AM arrival, then AM departure, PM arrival and PM departure in order. A fifth scan is rejected with a message.
- A second scan of the same card within 1 minute is ignored with a message.
- The app remembers the last recorded time. An entry that goes backwards is flagged, because someone may have changed the device clock.

## DTR output and computation rules

The system prints one monthly DTR per person in the CSC Form 48 layout, built from the attendance log and never typed by hand. The exact column layout must be copied from the Form 48 the barangay actually uses, because it has not been checked against the current official form.

- **Rows:** one per day of the month, with AM arrival, AM departure, PM arrival, PM departure, and undertime in hours and minutes.
- **Totals:** a total undertime line at the bottom of the month.
- **Certification and verification:** the "I certify on my honor" statement, a line for the employee, and the approver's name and approval date after the punong barangay verifies it.
- **Undertime:** late arrival plus early departure, measured against the person's schedule. The default schedule is 8:00 AM to 12:00 PM and 1:00 PM to 5:00 PM, and it can be set per person type.
- **Special days:** weekends, holidays, leave and field duty show as a word in the row, set by the DTR officer, so those days are not counted as absences.
- **Manual entries:** marked on the printed DTR so the approver can see which times were not scanned.
- **Printing:** the DTR officer prints it. Each reprint is logged.

## Data, integrity and sync with Supabase

The device is always written to first, and Supabase Postgres holds the permanent copy.

**On the device (IndexedDB through Dexie)**

- People, card tokens, PIN hashes, roles, the attendance log, corrections, the audit log, and a queue of records not yet uploaded.
- The attendance log is append-only. A correction is a new entry that points to the one it replaces, and the original stays.
- Each log entry has a unique ID, the person, the type (scan or manual), a UTC time, the local date, the device ID, the hash of the previous entry, and its own SHA-256 hash. A changed past entry breaks the chain.
- The card token is stored only as a SHA-256 hash, so the database does not hold usable tokens.
- A scan and its hash are saved in one transaction, so either both exist or neither does.

**PINs**

- PINs are hashed with PBKDF2-SHA-256 and a random salt per person. The 3-strike lockout is the real protection, since a 4-digit PIN has only 10,000 combinations.
- PIN hashes stay on the device. They are never uploaded or put in exports. After a device is replaced, the DTR officer issues new temporary PINs.

**Sync**

- When online, the app uploads new log entries to Supabase. The unique ID makes a retry safe, so no entry is duplicated.
- Supabase checks the hash chain again on its side.
- The DTR officer and approver sign in with Supabase Auth. Row-level security decides who reads and writes each table. The station device uses its own login that can add attendance entries but cannot change or delete them.
- The service key is never placed in the app.

**Backup**

- A one-tap export writes a JSON file, and a restore option verifies the hash chain before accepting it.
- The app asks the browser to keep its storage permanently. The DTR officer exports after printing each month.

## Tech stack

| Part | Choice | Reason |
|---|---|---|
| Language | TypeScript | Catches data-shape mistakes early in DTR math and log records |
| Build and PWA | Vite with vite-plugin-pwa (Workbox) | Generates the service worker and manifest for offline install |
| UI | React | Widely documented |
| Local database | IndexedDB through Dexie | Transactions keep a log entry and its hash together |
| Server and database | Supabase (Postgres, Auth, row-level security) | Permanent copy, logins for the two roles, server-side chain check |
| QR scanning | qr-scanner | Works across browsers, unlike the built-in barcode API |
| QR generation | qrcode | Makes the printable ID cards |
| PDF | jsPDF with jspdf-autotable | Draws the Form 48 table on the device |
| PIN hashing and log hashes | WebCrypto (PBKDF2-SHA-256, SHA-256) | Built into the browser |
| Dates | date-fns, stored as UTC plus local date | No daylight saving in the Philippines |
| Tests | Vitest, fake-indexeddb, Playwright | Unit tests for DTR math, lockout and the chain. End-to-end tests for scan, PIN and print |
| Hosting | Static host with free HTTPS (Cloudflare Pages or GitHub Pages) | The camera needs HTTPS. Only app files are hosted, not attendance data |

No performance numbers are claimed. Any speed or size figure must be measured on the actual station device before it is stated.

## Build phases and testing

The build runs in phases. Each phase ends with a report: files created or changed, what was implemented, how to run it, the test commands, any errors or unfinished work, and whether the tests passed. The next phase starts only after approval.

1. **Local core.** People, QR tokens, PINs, the scan flow, the append-only log and the hash chain, all on the device and tested alone.
2. **DTR.** Undertime computation, special days, and the Form 48 PDF.
3. **Roles and corrections.** Supabase Auth login for the DTR officer and approver, manual entries, approval, and the audit log.
4. **Sync and backup.** Upload queue, server-side chain check, row-level security, export and verified restore.
5. **Hardening and field trial.** Clock-change flag, lockout testing, install on the real station device, and a trial run at the hall.

**Tests that must exist before a phase is approved**

- DTR math: late arrival, early departure, missing scans, special days, and month boundaries.
- Hash chain: a changed or deleted past entry is detected.
- PIN lockout: the third wrong PIN locks, and only the DTR officer unlocks.
- Offline: a clock-in made with no network is saved and later uploaded exactly once.
- Row-level security: the station login cannot edit or delete entries, and an employee has no access.

## Open items left to the builder

- **Form 48 layout.** Copy the columns and wording from the form the barangay uses, and confirm the default schedule with them.
- **Who gets a DTR.** Not confirmed. Printing by person type is a setting, so this does not block the build.
- **Supabase terms.** Check the current free-tier limits, including whether an inactive project pauses, before relying on it. Decide who owns the Supabase account.
- **Retention.** The barangay sets how long attendance records are kept, and the Data Privacy Act notice that goes with it.
- **Station hardware.** Confirm the hall device has a working camera and can install a PWA.
- **Hosting.** Pick between Cloudflare Pages and GitHub Pages.

**Calls made by the designer that the owner can change**

- The card token is stored hashed on the device.
- PIN hashes are never synced or exported, so a replaced device needs new temporary PINs.
- Scans fill the four daily slots in order, and a fifth scan is rejected.
- A repeat scan within 1 minute is ignored.
- The default schedule is 8:00 AM to 12:00 PM and 1:00 PM to 5:00 PM.

## Builder additions (not in the PDF)

**Agreed with the owner on Dec 20, 2026**

1. **Fixed hash format.** The exact text that gets hashed for each log entry is fixed in phase 1, so Supabase can repeat the check in phase 4. The hash input is UTF-8 text: these 11 values in this order, joined by a single line feed, with no trailing line feed.

   `v`, `seq`, `id`, `personId`, `type`, `slot`, `atUtc`, `localDate`, `deviceId`, `replaces`, `prevHash`

   - `v` is the format version, `1`. A later change of fields uses a new version and leaves old entries alone.
   - `seq` is 1 for the first entry and rises by 1.
   - `slot` is `am_in`, `am_out`, `pm_in` or `pm_out`.
   - `atUtc` looks like `2026-12-21T00:03:00.000Z`. `localDate` looks like `2026-12-21`.
   - `replaces` is the ID of the corrected entry, or empty text.
   - `prevHash` is 64 zeros for the first entry. Hashes are lowercase hex.
2. **Philippine dates always.** Local dates and displayed times use a fixed UTC+8 offset and ignore the device's time zone setting.

**Builder's calls, open to change**

3. There is one chain per device. Corrections join the same chain.
4. The device also stores the sequence number and hash of the newest entry, so deleting the last entries is detected as well as changing earlier ones. Someone with full control of the device could still rebuild the whole chain. Only the Supabase copy in phase 4 can reveal that.
5. Because tokens are stored only as hashes, an existing card cannot be printed again. A reprint always issues a new token and revokes the old card.
6. A PIN reset also clears a lockout. An unlock keeps the current PIN.
7. The PIN screen returns to the scanner after 30 seconds without a key press, and nothing is saved.

**Decided by the owner on Dec 20, 2026**

- The screens follow the owner's Figma design.
- Officers and the approver log in with Supabase Auth, not the 4-digit PIN shown in the Figma design.
- Hosting is Vercel, deployed from GitHub. This replaces the Cloudflare Pages and GitHub Pages options named earlier.
- Cards show a color band and label by person type: Official red, Staff blue, Tanod green, BHW purple, Other gray.
