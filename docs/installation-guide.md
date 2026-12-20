# Installation guide

For whoever sets up the system at the barangay hall.

## What you need

- One laptop or tablet with a camera, for the station. Keep it plugged in.
- Chrome or Edge.
- A printer, and card stock or a laminator for the ID cards.
- Internet for the setup. Clocking in works without it afterwards.

## 1. Set up the server, once

Follow [supabase/SETUP.md](../supabase/SETUP.md) to the end. You will have:

- an **approver** account (usually the Punong Barangay),
- one or more **officer** accounts,
- one **station** account for the backup upload.

Public sign-up must stay off.

## 2. Set up the station

1. Open the system's https address in Chrome or Edge.
2. Install it: the install icon in the address bar, or **Add to Home Screen**.
3. Open the installed app once while online.
4. Set the screen never to sleep, and check that the date and time are correct.
5. Allow the camera when asked.
6. Sign in at **Officer**. Each officer and approver signs in once while online on this device; after that, sign-in works offline for 30 days.
7. Open **Officer > Backup** and sign in with the station account to start uploading.

## 3. Register the staff

1. **Officer > People**: add each person.
2. Set their duty schedule.
3. Print their card at **100% scale** and give it to them with the temporary PIN.
4. Watch each person do a first clock-in and choose their own PIN.

## Every week

Open **Officer > Backup**. Check that the last upload is recent, then save a backup file to a flash drive kept somewhere else.

## If the device breaks or is replaced

1. Stop using the old device.
2. Install the app on the new one as above.
3. **Officer > Backup > Restore from a backup file.**
4. Hand out the new temporary PINs shown. The printed cards keep working.

Anything recorded after the last backup file was saved is not in it. On an empty device, officers can also restore from the server copy under Backup. This needs `supabase/migrations/0003_restore.sql` to have been run, and only has what a station has uploaded.
