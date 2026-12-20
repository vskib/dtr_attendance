# Duty schedule report

For the owner and whoever runs the hall station. It follows the [phase 1 report](phase-1-report.md). The rules are in the [design](superpowers/specs/2026-12-20-duty-schedule-design.md).

## Files created or changed

- Logic: `src/core/schedule.ts` (weekly duty, one-day changes, notes), `dayResult.ts` (late, early, absent, missing), `dayList.ts` (everyone's day), `attendance.ts` (which time a scan fills), `db.ts` (three new tables; old data is kept).
- Screens: `src/ui/` (schedule form, attendance list, Change duty, Note, and the extra line at the station).
- Tests: `tests/` (logic) and `e2e/` (browser).
- Docs: this report, the design, and the README.

## What was implemented

- **Schedules.** Each person has their own duty days and hours, with or without a break. Someone with no schedule set has Monday to Friday, 8:00 AM to 12:00 PM and 1:00 PM to 5:00 PM. A new schedule starts today or later, so past days are still judged by the old one.
- **Attendance list.** For any date: each person's duty hours, the times they scanned, and what they mean: On time, Late, Left early, Absent, Not in yet, Missing, Scheduled (a later day), or Added this day (the day they were registered). People with no duty and no scans are at the bottom.
- **Work on a day off.** The scan is always recorded. The station says "Not on your schedule today." and the list says "Not on regular schedule".
- **Change duty.** Give someone duty on one date, or take it off, with a reason. The reason shows in the list.
- **Note.** One short note for a person's day.
- Schedules, changes and notes are only ever added, never erased. Each one is also written to the officer's action log.

## How to run it

Start the app as the `README.md` says. Then, on the **Officer** page:

1. **Set the hours.** Under **People**, press **Schedule** beside a name. For several people, tick them and press **Set schedule**.
2. **See a day.** Press **Attendance**. It opens on today. Use **Previous day**, **Next day** or the date.
3. **Someone covers for another person.** Find the date, press **Change duty** beside the substitute, enter the hours and the reason. Do this before they scan, if you can.
4. **A holiday or leave.** Press **Change duty**, tick **No duty this day**, and enter the reason. For now this is done for each person.
5. **Add a note.** Press **Note**. To remove it, empty the field and save.

## Test commands

`npm test` (logic) and `npm run e2e` (browser).

## Errors or unfinished work

Known limits:

- **No login.** Until phase 3, anyone at the device can change schedules, duty and notes. Do not use this for real records.
- Late and early are counted to the minute, with no grace period.
- **Missing times show as soon as the duty ends.** Someone who stays late shows "Missing: PM departure" until they scan out.
- While the duty is still running, the labels judge only the times scanned so far. Someone who skips the morning and arrives for the afternoon can show "On time" until the duty ends, and then the missing times appear.
- If someone misses both noon scans, the scan at the end of duty is saved as PM departure, and the noon times show as missing. If they leave before the last hour of duty, that scan is saved as AM departure. Someone who returns from a scanned lunch in the last hour is saved as leaving. Correcting these needs phase 3.
- On a day with no duty, someone who works only the afternoon has two times, PM arrival and PM departure. Assign a substitute for a split evening duty before they scan.
- Duty cannot cross midnight.
- Holidays must be taken off one person and one date at a time until the rest of phase 2.
- The open list does not update by itself. It is read again when you change the day, save something, or come back to the page.
- Schedules and notes are kept only on this device, as all records are, with no backup.

Not tested: a real iPhone or tablet, Safari, Firefox, a real screen reader, and the hall's own device. The limits of phase 1 still apply.

## Did the tests pass

Final run (Dec 20, 2026):

```
 Test Files  10 passed (10)
      Tests  153 passed (153)

  104 passed (51.8s)
```

The first is `npm test`, the second `npm run e2e`. `npm run build` is clean.
