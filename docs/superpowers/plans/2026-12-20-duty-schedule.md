# Duty Schedule Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-person duty schedules that decide how each day's scans are labelled and judged, with a daily attendance list and an off-schedule note.

**Architecture:** `src/core/schedule.ts` stores append-only schedules and answers "what duty did this person have on this date". `src/core/dayResult.ts` is pure and turns duty plus scans into a result. `attendance.ts` uses the duty only to choose the slot. The UI adds one dialog and one screen.

**Tech Stack:** unchanged; no new packages.

**Spec:** [2026-12-20-duty-schedule-design.md](../specs/2026-12-20-duty-schedule-design.md)

## Global Constraints

- The phase 1 plan's Global Constraints still bind, except that the slot order follows this spec's rule 5.
- The log entry fields and hash format do not change. Existing databases upgrade with all data kept.
- A scan is never refused because of the schedule.
- Schedules, duty changes and notes are append-only; newest wins.
- Dates are `YYYY-MM-DD` and times `HH:MM` (24-hour) in storage, Philippine time always; screens show `8:00 AM`.
- Wording on screen: plain, short English, as in the existing screens.
- Tests that expect a given slot must fix the clock. They may not depend on the hour they run.

## Review Focus

1. A device with phase 1 data opens the new version: people, cards and log are intact and the chain verifies (Task 1).
2. A schedule changed today does not change how yesterday is judged (Tasks 1 and 2).
3. A substitute scans on their day off: recorded, with the note, and not marked late (Tasks 2 and 4).
4. A 2 PM to 10 PM tanod arrives at 1:50 PM and leaves at 10:05 PM: PM arrival and PM departure, on time (Task 2).
5. A schedule set for several people includes someone hidden by the search: the dialog names them (Task 3).

---

### Task 1: Schedule storage

**Files:** Create `src/core/schedule.ts`, `tests/schedule.test.ts`. Modify `src/core/db.ts`, `src/core/time.ts`, `src/core/people.ts` (export `UNVERIFIED_OFFICER` and `requireReason`).

**Produces:**

```ts
// db.ts, Dexie version 2 (version 1 stays declared)
export interface Block { start: string; end: string }
export type Duty = [Block] | [Block, Block]
export type Week = (Duty | null)[]            // 7 items, index 0 = Sunday
export interface ScheduleRow { seq?: number; personId: string; from: string; week: Week; atUtc: string }
export interface DutyChangeRow { seq?: number; personId: string; date: string; duty: Duty | null; reason: string; atUtc: string }
export interface NoteRow { seq?: number; personId: string; date: string; text: string; atUtc: string }
// tables: schedules '++seq, personId' · dutyChanges '++seq, personId, date' · notes '++seq, date', all with the append-only hooks
// AuditAction adds 'schedule_set' | 'duty_changed' | 'note_set'

// time.ts
export function localMinutes(d: Date): number          // minutes since Philippine midnight
export function weekday(date: string): number          // 0 = Sunday
export function formatHHMM(hhmm: string): string       // '13:05' -> '1:05 PM'

// schedule.ts
export const DEFAULT_WEEK: Week
export function dutyProblem(duty: Duty): string | null // message for the form, or null
export function setSchedule(db, personIds: string[], week: Week, from: string, now: Date): Promise<void>
export function changeDuty(db, personIds: string[], date: string, duty: Duty | null, reason: string, now: Date): Promise<void>
export function setNote(db, personId: string, date: string, text: string, now: Date): Promise<void> // empty text clears
export interface DayDuty { duty: Duty | null; regular: boolean; assigned: boolean; reason: string | null }
export function dutyOn(db, personId: string, date: string): Promise<DayDuty>
export function weekOn(db, personId: string, date: string): Promise<Week>
```

`regular`: the weekly schedule has duty that weekday. `assigned`: a change gives duty on that date. `reason`: the newest change's reason. The week that counts is the one with the latest `from` on or before the date; on a tie, the highest `seq`.

- [ ] **Step 1: Write failing tests** in `tests/schedule.test.ts`:
  - version 1 database (created with Dexie directly, one person, card and log entry) opens with `openDb`; rows equal, `verifyDbChain` ok
  - no schedule: Monday `2026-12-21` gives 08:00-12:00 and 13:00-17:00; Sunday `2026-12-20` gives `duty: null, regular: false`
  - new week from `2026-12-28`: `2026-12-21` keeps the old duty, `2026-12-28` has the new one
  - two weeks with the same `from`: the later saved one counts
  - `from` before today rejects with `'the start date cannot be in the past'` and saves nothing
  - duty added on a Sunday: `regular: false, assigned: true`; duty removed on a Monday: `duty: null, regular: true, assigned: false`; a second change wins
  - `changeDuty` accepts a past date and rejects a blank reason
  - `dutyProblem`: end not after start, overlapping blocks, malformed time each give a message; `14:00-22:00` gives null; `setSchedule` and `changeDuty` reject any duty with a problem
  - an unknown person among three saves nothing for anyone; each successful save writes one audit row per person
  - update and delete on the three tables throw `append-only`
  - `localMinutes(new Date('2026-12-21T05:05:00Z'))` is 785
- [ ] **Step 2:** `npx vitest run tests/schedule.test.ts`: FAIL, module missing.
- [ ] **Step 3:** Implement the interfaces above.
- [ ] **Step 4:** `npm test` and `npm run build`: PASS.
- [ ] **Step 5:** Commit `feat: store duty schedules, single-day changes and notes`.

### Task 2: Scan slots and day result

**Files:** Create `src/core/dayResult.ts`, `tests/dayResult.test.ts`. Modify `src/core/attendance.ts`, `tests/attendance.test.ts`, and any e2e test that expects a slot (fix its clock at 8:00 AM Philippine time).

**Consumes:** `dutyOn`, `Duty`, `DayDuty`, `localMinutes`.

**Produces:**

```ts
// attendance.ts
export function chooseSlot(duty: Duty | null, used: ReadonlySet<Slot>, minutes: number): Slot | null // null = day full
// ClockResult 'recorded' adds: onSchedule: boolean   (that date has duty, regular or assigned)

// dayResult.ts
export interface DayResult {
  status: 'off' | 'notYet' | 'absent' | 'present'
  lateMin: number; earlyMin: number
  missing: Slot[]
  offSchedule: boolean
}
export function dayResult(i: { day: DayDuty; entries: Pick<LogEntry, 'slot' | 'atUtc'>[]; date: string; registeredOn: string; now: Date }): DayResult
```

`chooseSlot` takes the first slot in the day's order that comes after every used slot. Read the duty inside the same check that reads the person's entries.

- [ ] **Step 1: Write failing tests.** `chooseSlot`:

| Duty | Scans at | Slots |
|---|---|---|
| 8-12, 1-5 | 8:00, 12:00, 1:00, 5:00 PM | am_in, am_out, pm_in, pm_out, then null |
| 8-12, 1-5 | 12:55 PM, 5:00 PM | pm_in, pm_out, then null |
| 2-10 PM | 1:50 PM, 10:05 PM | pm_in, pm_out, then null |
| 1-5 PM | 11:50 AM, 5:00 PM | pm_in, pm_out |
| 6 AM-2 PM | 6:00 AM, 2:00 PM | am_in, pm_out, then null |
| 8 AM-12 PM | 8:00, 12:05 PM | am_in, am_out, then null |
| 2-5, 6-10 PM | 2:00, 5:00, 6:00, 10:00 PM | all four in order |
| none | 6:00 PM, 10:00 PM | pm_in, pm_out |
| none | 9:00, 11:00 AM, 1:00 PM | am_in, am_out, pm_in |

  `dayResult`: 8:00:59 is not late, 8:01 is 1; leaving 4:45 PM is 15 early; late in both blocks adds up; before the duty ends with no scans is `notYet`, after it is `absent`; registration day is never `absent`; unassigned scan on a day off is `present, offSchedule`, 0 late; assigned duty on a day off is `offSchedule` and measures late; assigned and no scans after the end is `absent, offSchedule`; a day off with no scans is `off`; duty removed and no scans is `off`; only `am_in` on a past date lists the other three as missing, and lists none today.

  `clockIn`: a scan on a day with no duty records with `onSchedule: false`; the tamper-evident chain still verifies.
- [ ] **Step 2:** Run both files: FAIL.
- [ ] **Step 3:** Implement. Update the existing midnight test: 11:59 PM now gives `pm_in`.
- [ ] **Step 4:** `npm test`, `npm run build`, `npm run e2e`: PASS.
- [ ] **Step 5:** Commit `feat: judge scans against the duty schedule`.

### Task 3: Schedule dialog

**Files:** Create `src/ui/ScheduleDialog.tsx`, `e2e/schedule.spec.ts`. Modify `Officer.tsx`, `BatchPrint.tsx` (`SelectionBar` gains "Set schedule (N)"), `app.css`.

**Consumes:** `setSchedule`, `weekOn`, `dutyProblem`, `BatchPeople` (names, with hidden ones marked).

- Each person row has a **Schedule** button. The dialog starts from that person's current week; for several people it starts from the default and says "This replaces the schedule of everyone listed."
- One row per day, Monday first: a duty checkbox, Start, End, a **Break** checkbox with break start and end. "Copy Monday to all ticked days" fills the rest. Native `time` inputs.
- "Applies from" date, today by default, earliest today. Save shows errors beside the day.
- Saving clears the selection and focuses the opener, like the other dialogs.

- [ ] **Step 1: Write failing e2e tests:** one person's week saved and shown again on reopening; two ticked people, one hidden by search, both named and both saved; end before start shows the message and saves nothing; keyboard only; 390 px wide without sideways scrolling.
- [ ] **Step 2:** `npx playwright test e2e/schedule.spec.ts`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** All three suites: PASS.
- [ ] **Step 5:** Commit `feat: set duty schedules from the officer page`.

### Task 4: Attendance screen and station note

**Files:** Create `src/core/dayList.ts`, `src/ui/Attendance.tsx`, `tests/dayList.test.ts`, `e2e/attendance.spec.ts`. Modify `Officer.tsx`, `types.ts`, `Dialogs.tsx`, `StationNotice.tsx`, `app.css`, `README.md`, `docs/phase-1-report.md` (link only). Create `docs/duty-schedule-report.md`.

**Produces:** `listDay(db, date: string, now: Date): Promise<DayRow[]>` with `DayRow = { person: Person; day: DayDuty; entries: LogEntry[]; result: DayResult; note: string }`, sorted like `listPeople`, without people registered after that date, read in one transaction.

- **People** and **Attendance** buttons under the Officer title switch screens. Attendance opens on today, with Previous day, a date field, Next day.
- Each row: name, position, duty hours or "No duty", the recorded times with their names, and labels with text (never color alone): "On time", "Late 12 min", "Left early 15 min", "Absent", "Not in yet", "Missing: PM departure", "Not on regular schedule". The assignment reason and officer note appear under the labels.
- **Change duty**: assign hours or "No duty this day", with a reason. **Note**: one text field, empty clears.
- Days off with no scans are grouped at the bottom under "No duty".
- Station: unassigned scan with no duty adds the line "Not on your schedule today."
- `dayFull` text becomes "All times for today are already recorded."

- [ ] **Step 1: Write failing tests.** Unit: order, future registrations left out, newest note counts, cleared note is empty. E2e: day-off scan shows the station line and the list label; assigned duty with the reason "Covered for Juan" shows both label and reason; late and absent labels at fixed times; a note survives a reload; 390 px wide; works offline.
- [ ] **Step 2:** Run them: FAIL.
- [ ] **Step 3:** Implement and write the docs, including the known limits in the spec.
- [ ] **Step 4:** All three suites: PASS.
- [ ] **Step 5:** Commit `feat: daily attendance list with off-schedule notes`.
