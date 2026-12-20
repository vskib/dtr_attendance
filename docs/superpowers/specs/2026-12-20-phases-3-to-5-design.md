# Phases 3 to 5: login, corrections, sync and hardening

Dec 20, 2026. Fills in the [main design](2026-12-20-barangay-qr-dtr-design.md) where it leaves the how to the builder. The owner approved continuing through all phases on Dec 20, 2026. Everything below that the main design does not say is the builder's call and open to change.

## Phase 3: login, corrections, approval

**Accounts.** Officers and the approver have Supabase Auth accounts (email and password), made by the project owner in the Supabase dashboard. Public sign-up is off. A `staff_roles` table says who is `officer`, `approver`, or both. The approver gives or removes the officer role in the app. The first approver is set once, in the dashboard.

**Offline sign-in.** The hall may have no internet, so:
- The first sign-in on a device needs internet. It saves the account's roles and a salted PBKDF2-SHA-256 check value of the password (600,000 iterations), never the password.
- Later sign-ins work offline against that check value for 30 days after the last online one.
- 5 wrong offline passwords in a row need an online sign-in.
- A role taken away takes effect on the device the next time it is online.
- The officer page signs out after 10 minutes without use, and when leaving for the station. An unfinished one-time card or PIN screen stays up until Done.

**What needs a login.** Everything on the officer page. The station needs none. Every audit row stores the real account instead of "officer (not signed in)". Without a configured Supabase project the app keeps today's test mode and its warning.

**Corrections.** An officer can add a missed time, replace a wrong time, or remove a wrong scan, always with a reason.
- Adding and replacing write a `manual` log entry in the same hash chain. Removing is an append-only correction row that points to the entry. The original always stays.
- A correction counts at once, marked "Waiting for approval". A rejected one stops counting and the earlier state returns.
- No correction for a future time, for a date before registration, or for the same time twice.
- The officer who made a correction may approve it only if they also hold the approver role. Both actions are recorded.

**DTR approval.** The approver approves a person's month after it ends, when no correction is waiting. The approval stores a SHA-256 of the printed rows, the approver's name and the date, and these print on the form. If any row changes afterwards, the approval no longer matches and the form prints as not approved.

## Phase 4: sync, backup, restore

- **Upload queue.** Every append-only row gets a stable ID. The device uploads what the server has not confirmed, in order, and retries. The same ID twice is accepted once.
- **Station account.** The device signs in with its own account, set up once by an officer. It may add rows and read nothing else. It cannot change or delete.
- **Server check.** A Postgres trigger recomputes each log entry's hash, its link to the previous entry and its sequence number, and refuses a mismatch. A break shows on the officer page.
- **Never uploaded or exported:** PIN hashes, salts, offline sign-in values. Card token hashes are, so cards keep working after a restore.
- **Export and restore.** One tap saves a JSON file. Restore works only on an empty device, checks the whole chain first, and gives each person a new temporary PIN. A restored device starts its own new chain, and the old one is kept beside it.
- **Row-level security** on every table, with tests run as the station, an officer, an approver, a signed-in stranger and nobody.

## Phase 5: hardening and trial

- A clock-in whose time is earlier than the latest recorded one is saved and flagged "Clock went back" for the officer, in an append-only flags table, so the hash format does not change.
- Tests for lockout, a full day with many people, storage nearly full, and an update installed over old data.
- Installation guide for the hall device, a one-page guide for staff, a trial checklist, and a Data Privacy Act notice for the barangay to complete.
- The trial at the hall is done by people. The phase is not complete until they report it.

## Testing without the owner's project

Database rules are SQL migrations in `supabase/migrations`, tested on this laptop against a real Postgres engine. Tests never touch the owner's project. The app needs only the project URL and the publishable key. The service key is never requested, stored or used.

## Known limits

- Someone with full control of the hall device can tamper with it until its next upload. After that, the server copy reveals it.
- Offline sign-in is only as strong as the password, because the check value is on the device.
