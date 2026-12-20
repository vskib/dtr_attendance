# Phase 3: Login, Corrections and Approval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Only signed-in officers and the approver can use the officer page, missed or wrong times can be corrected with a reason, and the approver decides on corrections and monthly DTRs.

**Architecture:** `src/core/session.ts` holds the sign-in rules behind a small `AuthServer` interface, so tests need no network. `src/cloud/supabase.ts` is the only file that imports Supabase. Corrections are new rows; `effectiveEntries` turns the log plus corrections and decisions into the times that count, and every reader uses it.

**Tech Stack:** adds `@supabase/supabase-js` 2.120.1; dev: `@electric-sql/pglite` 0.6.3 to run the SQL rules in tests.

**Spec:** [2026-12-20-phases-3-to-5-design.md](../specs/2026-12-20-phases-3-to-5-design.md), Phase 3, and the main design's "Roles" and "Clock-in flow".

## Global Constraints

- The Global Constraints of the two phase 2 plans still bind.
- Exact versions, `npm i -E`. Supabase loads with a dynamic `import()`; the station never waits for the network.
- The config holds only the project URL and the publishable key. No secret key, database password or user password is stored, logged, committed or asked for. Tests never contact the owner's project.
- The station works with no login and no network, always.
- All officer actions take an `Actor` and write it to the audit log. No function keeps a default actor.
- Corrections, decisions and approvals are append-only. The original scan is never changed.
- The hash format does not change. Added and replaced times are `manual` log entries; `replaces` holds the replaced entry's ID.

## Review Focus

1. Internet drops after sign-in, or is absent in the morning: the officer still gets in (Task 8).
2. An officer walks away: the page locks after 10 minutes, but never in the middle of a one-time card or a save (Task 8).
3. A correction is rejected after the DTR was approved: the approval stops matching (Task 10).
4. Two corrections for the same time: the newer one counts, and rejecting it brings back the older one (Task 9).
5. Someone with a valid account but no role signs in: refused, with a clear message (Tasks 7 and 8).

---

### Task 7: Database setup for accounts and roles

**Files:** Create `supabase/migrations/0001_roles.sql`, `supabase/SETUP.md`, `tests/sql/harness.ts`, `tests/sql/roles.test.ts`.

**Produces:** table `staff_roles(user_id uuid, role text check in ('officer','approver'), active boolean, full_name text, changed_by uuid, changed_at timestamptz, primary key (user_id, role))`; table `role_history` (append-only, filled by trigger); functions `my_roles()` returning `(role, full_name)` for the caller, `list_officers()` and `set_officer(target_email text, full_name text, active boolean)` for approvers only. All security-definer functions set an empty `search_path`, and `execute` is revoked from `public` and `anon`.

`harness.ts` starts PGlite with the `anon` and `authenticated` roles, an `auth.users` table and `auth.uid()` as Supabase provides them, then applies every migration, and gives `as(userId | 'anon', sql)`.

`SETUP.md`, for the owner, step by step: run the file in the SQL Editor; add the approver and officer under Authentication; one SQL line that makes the first approver by email; how to check it worked. Safe to run twice.

- [ ] **Step 1: Write failing tests:** nobody and a stranger read no rows and get no roles; an officer cannot change any role; an approver adds and removes an officer by email; an unknown email gives a clear error; nobody can write the tables directly; the last active approver cannot be removed; history keeps both changes; applying the file twice works.
- [ ] **Step 2:** `npx vitest run tests/sql`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`, `npm run build`: PASS.
- [ ] **Step 5:** Commit `feat: database rules for officer and approver roles`.

### Task 8: Sign-in

**Files:** Create `src/core/session.ts`, `src/cloud/supabase.ts`, `src/cloud/config.ts`, `src/ui/SignIn.tsx`, `src/ui/Officers.tsx`, `tests/session.test.ts`, `e2e/signin.spec.ts`. Modify every core function that writes the audit log, `App.tsx`, `Officer.tsx`, `Header.tsx`, `db.ts` (table `accounts`, keyed by email), `README.md`.

**Produces:**

```ts
export type Role = 'officer' | 'approver'
export interface Actor { id: string; name: string; email: string; roles: Role[] }
export interface AuthServer {
  signIn(email: string, password: string): Promise<{ kind: 'ok'; id: string; name: string; roles: Role[] } | { kind: 'wrong' } | { kind: 'offline' }>
  signOut(): Promise<void>
}
export type SignInResult = { kind: 'ok'; actor: Actor; offline: boolean } | { kind: 'wrong' } | { kind: 'noRole' }
  | { kind: 'needsInternet' }          // never signed in here, 30 days passed, or 5 wrong offline tries
export function signIn(db, server: AuthServer, email: string, password: string, now: Date): Promise<SignInResult>
```

- Online first with an 8 second limit, then the offline check. An online "wrong" never falls back to the offline value. An online sign-in with no role deletes the saved offline value.
- 10 minutes without a key press, tap or pointer move signs out, unless the page is blocked by a one-time screen or a save. Going to the station signs out. The password is never kept in state after the call.
- The approver sees an **Officers** screen: add by email and full name, remove. It needs internet and says so.
- With no config (`VITE_SUPABASE_URL` unset) the page stays in test mode with today's warning. Production config is committed in `.env.production`, because both values are public. E2e builds use a fake server chosen only in `--mode e2e`.

- [ ] **Step 1: Write failing tests**, one for each rule above and Review Focus 1, 2 and 5; plus: audit rows carry the signed-in name and ID; no password, token or check value appears in the audit log, the console or local storage; the station works while the sign-in server hangs.
- [ ] **Step 2:** Run them: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** All three suites: PASS.
- [ ] **Step 5:** Commit `feat: officer and approver sign-in, also offline`.

### Task 9: Corrections

**Files:** Create `src/core/corrections.ts`, `src/ui/CorrectionDialog.tsx`, `tests/corrections.test.ts`, `e2e/corrections.spec.ts`. Modify `db.ts`, `attendance.ts`, `dayList.ts`, `dtr.ts`, `Attendance.tsx`.

**Produces:**

```ts
export interface CorrectionRow { seq?: number; id: string; kind: 'add' | 'replace' | 'remove'; personId: string; date: string; slot: Slot; entryId: string | null; targetId: string | null; reason: string; byId: string; byName: string; atUtc: string }
export interface DecisionRow { seq?: number; correctionId: string; approved: boolean; reason: string; byId: string; byName: string; atUtc: string }
export function correct(db, input: { kind; personId; date; slot; time?: string; targetId?: string; reason: string }, actor: Actor, now: Date): Promise<void>
export function decide(db, correctionId: string, approved: boolean, reason: string, actor: Actor, now: Date): Promise<void>
export interface EffectiveEntry extends LogEntry { correction: 'none' | 'waiting' | 'approved' }
export function effectiveEntries(entries: LogEntry[], corrections: CorrectionRow[], decisions: DecisionRow[]): EffectiveEntry[]
```

- The log entry and its correction row are saved in one transaction. The 1-minute rule looks at scans only, not manual entries.
- Officer role to correct, approver role to decide. A decision is final; a rejection needs a reason.
- Refused: a future time, a date before registration, adding a time already filled, a target that no longer counts, times out of order within the day, a blank reason.
- `chooseSlot`, the day list and the DTR all read `effectiveEntries`.
- The Attendance row gets **Correct times**. The approver sees **To approve (N)** with the person, date, old time, new time, reason and who asked.

- [ ] **Step 1: Write failing tests** for each rule and Review Focus 4; the chain verifies after every kind; a person whose missed arrival was added scans next into the right time; rejected changes restore the earlier state exactly.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** All suites PASS.
- [ ] **Step 5:** Commit `feat: corrections with reasons and approval`.

### Task 10: DTR approval

**Files:** Create `src/core/dtrApproval.ts`, `tests/dtrApproval.test.ts`, `docs/phase-3-report.md`. Modify `db.ts`, `DtrScreen.tsx`, `dtrPdf.ts`, `e2e/dtr.spec.ts`, `README.md`.

**Produces:** `approveDtr(db, personId, month, actor, now)`, `dtrStatus(db, dtr): Promise<{ kind: 'approved'; byName: string; atUtc: string } | { kind: 'changed' } | { kind: 'none' } | { kind: 'waiting'; count: number }>`, and `dtrHash(dtr): Promise<string>` over a fixed text form of the person, month, hours, every row and the total.

- Refused before the month ends, and while a correction for that month waits.
- The PDF prints the approver's name and date only when the status is `approved`. Otherwise those lines stay blank.

- [ ] **Step 1: Write failing tests** for each rule and Review Focus 3; approving several people at once; the approval survives a reload.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** All suites PASS.
- [ ] **Step 5:** Commit `feat: approve monthly DTRs`.
