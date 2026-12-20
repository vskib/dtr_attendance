# Duty schedule and attendance list: design

Dec 20, 2026. Extends the [main design](2026-12-20-barangay-qr-dtr-design.md). It is the first part of phase 2.

## Intent

Attendance should be judged against each person's own duty hours, so lateness, early departure and absence are correct. A person who works on a day outside their regular schedule is still recorded, and the day carries a note saying so.

## Goals

- Weekly duty days and hours for each person, set for one or many people at once.
- Changes for a single date: assign duty, or take it off, with a reason.
- A daily attendance list: on time, late, left early, absent, and "Not on regular schedule".
- A free-text officer note for a person and date.

## Non-goals

- Form 48, undertime totals, and leave, holiday and field duty codes (rest of phase 2).
- Editing or adding a scan (phase 3), login (phase 3), sync (phase 4).
- Duty that crosses midnight. The owner said duty ends around 10 PM.

## Anti-goals

- Refusing a clock-in because the person has no duty that day.
- A schedule change that silently changes how past days are judged.
- Any change to a saved scan or to the hash format.

## Approaches

| Option | Trade-off | Decision |
|---|---|---|
| One schedule per person type | Least setup, but tanods and others keep different hours | Not chosen |
| Weekly schedule per person, plus changes for single dates | Little upkeep, and covers substitutes and days off | **Chosen**, as proposed to the owner |
| A roster typed for every date | Exact, but someone must fill it in every week | Not chosen |

## Rules

Agreed with the owner: duty is per person; work outside the schedule is recorded with a note; duty does not cross midnight.

Builder's calls, open to change:

1. **Default.** A person with no schedule set has Monday to Friday, 8:00 AM to 12:00 PM and 1:00 PM to 5:00 PM.
2. **Hours.** A duty day has one block (arrival and departure) or two blocks (with a break). Blocks end after they start, do not overlap, and stay within one date.
3. **Start date.** A weekly schedule applies from a chosen date, today or later. Earlier days keep the schedule they had. A past day can be corrected only with a single-date change and a reason.
4. **History.** Schedules, single-date changes and notes are only ever added. The newest one counts. Each is also written to the audit log.
5. **Which time a scan fills.** The four times and the hash format stay. What changes is the choice of time:
   - One block: arrival, then departure. Before noon these are the AM times, from noon the PM times. A block that crosses noon uses AM arrival and PM departure.
   - Two blocks: the four times in order. If the first scan of the day is at or after the end of the first block, it is PM arrival.
   - No duty that day: the four times in order. If the first scan is at or after 12:00 PM, it is PM arrival.
   - Near the end of duty, a scan is the departure. If the person already scanned that day, a scan in the last 60 minutes of the last block (its second half, if the block is shorter than 2 hours) or later fills the day's final departure.
   - When the last time is filled, another scan is refused, as now.
6. **Late and early.** Whole minutes, seconds ignored, no grace period.
7. **Absent** shows once that day's duty has ended with no scans. It is never shown for the day the person was registered or earlier.
8. **Missing scans** show as soon as that day's duty is over. They are not counted as minutes. Someone who stays late shows "Missing: PM departure" until they scan out.
9. **Not on regular schedule** shows when the weekly schedule has no duty that day and the person either scanned or was assigned duty. It also shows when the regular duty was taken off for that date and the person scanned. If assigned, late and early are measured against the assigned hours. If not assigned, they are not measured.
10. **Station.** After an unassigned scan on a day with no duty, the station adds "Not on your schedule today."

## Known limits

- If someone misses both noon scans, the scan at the end of duty is saved as PM departure, and the noon times show as missing. If they leave before the last hour, that scan is still saved as AM departure. Correcting either needs phase 3.
- On a day with no duty, someone who works only the afternoon has two times, PM arrival and PM departure. Assign a substitute for a split evening duty before they scan.
- Until phase 3 there is no login, so anyone at the device can change schedules.
- Holidays must be taken off as single-date changes until the rest of phase 2.
