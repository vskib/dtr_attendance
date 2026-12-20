# Trial checklist

Run this with a few people for at least one week, keeping the paper logbook as well. Nothing here has been tested by the developer yet. Write the date and result beside each line.

## Clocking in

- [ ] A card scans at arm's length in normal light and in the evening.
- [ ] First use asks for a new PIN.
- [ ] Morning in, lunch out, lunch in and afternoon out are recorded in order.
- [ ] A second scan within a minute is not recorded twice.
- [ ] Three wrong PINs lock the account, and the officer can unlock it.
- [ ] Clocking in works with the internet off.
- [ ] Turning the device off and on keeps the records.

## Officer and approver

- [ ] Sign in online, then again offline.
- [ ] An officer cannot approve; an approver can.
- [ ] A correction shows as waiting, and counts only after approval.
- [ ] A month's DTR can be approved, and the PDF matches the paper logbook and the barangay's own Form 48.
- [ ] A change after approval shows that the DTR changed.

## Backup

- [ ] Records upload, and appear in the `records` table in Supabase.
- [ ] After working offline, the waiting records upload when the internet returns.
- [ ] A backup file restores on a second, empty device; cards scan there with the new PINs.
- [ ] Setting the device clock back one hour, then scanning, shows "Clock went back".

## Before real use

- [ ] A new version of the app reaches the station (close all its tabs and reopen).
- [ ] The privacy notice is completed, posted and explained to staff.
- [ ] Someone other than the developer has checked the Supabase setup.
