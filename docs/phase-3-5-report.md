# Phases 3 to 5: what was built

## Built

- **Sign-in:** officers and approvers use Supabase accounts; works offline for 30 days after one online sign-in.
- **Corrections:** times added, replaced or removed by hand with a reason; they count after approval.
- **DTR approval:** the approver approves a month; the PDF shows their name, and a later change is flagged.
- **Server copy:** new records upload in the background. The server only accepts additions and checks the order and hash of attendance entries.
- **Backup file:** save and restore (empty devices only).
- **Clock check:** a scan earlier than the scan before it is marked "Clock went back".
- **Documents:** installation guide, staff guide, trial checklist, privacy notice draft.

## Not tested

Everything here compiles and builds. The app code for these phases has not been tried. The automated tests were later removed from the project. The upload database file has only been loaded twice into a local Postgres, so the upload itself has never run. The DTR PDF has not been looked at. The security review of the database files is not complete.

## Choices made

- The signed-in person is held by the app and written into the audit log.
- A restored device continues the same attendance chain on the server. If the old device is still used, the server keeps both copies and does not warn you, so retire the old one.
- Restoring from the server copy works on an empty device only, after `0003_restore.sql` is run.
- The hall trial, storage-full, full-day and update checks are left to people, using the checklist.
