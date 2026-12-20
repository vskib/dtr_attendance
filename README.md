# Barangay Attendance (QR card + PIN)

**Not yet ready for real records.** Sign-in, approvals, the server copy and backup are built but have not been tested. Go through the [trial checklist](docs/trial-checklist.md) first.

- [Installation guide](docs/installation-guide.md)
- [Staff guide](docs/staff-guide.md) (one page)
- [Trial checklist](docs/trial-checklist.md)
- [Privacy notice](docs/privacy-notice.md) (to be completed by the barangay)
- [Supabase setup](supabase/SETUP.md)

A build with `.env.production` asks the officer to sign in. A build without a Supabase address is test mode: no login, so anyone at the device can change anything.

## Where your records live

- Records are kept separately for each device, each browser and each web address.
- People added on the laptop do not exist on an iPhone.
- People added on `localhost` or on a Vercel preview address do not exist on the main address.
- A card works only where it was made. Anywhere else it says "Card not recognized".
- On an iPhone or iPad, the Safari tab and the Home Screen app also keep separate records.
- The browser can delete the data when space runs low. The app asks the browser to keep it, but the browser may say no.
- Safari may delete the data after about a week without use, if the app is not on the Home Screen.
- **Officer > Backup** keeps a copy on the server and saves a backup file. Restore works only on an empty device.

Cards have a color band and a label by type: Official red, Staff blue, Tanod green, BHW purple, Other gray.

What it does now: add people, print their QR cards, scan a card with the camera, enter a PIN, and record the clock-in. Each person has a duty schedule, and the Attendance list shows who is on time, late or absent. It works with no internet after the first visit.

## Install and run

You need Node.js 22.12 or newer. In this folder:

```
npm install
npm run build
npm run preview
```

Open the address that `preview` prints (usually http://localhost:4173) in Chrome or Edge.

## Try it with a real card

1. `npm run build`, then `npm run preview`.
2. Open the address in Chrome or Edge on this computer.
3. Go to **Officer** and add a made-up person (not a real employee).
4. Print the card at **100% scale**. The printed card should measure 85.6 x 54 mm.
5. Go back to the station and scan the card. Enter the temporary PIN shown when the card was made, then choose a new PIN.

## Print many cards at once

1. On the **Officer** page, tick the people, then press **Print cards**.
2. Check the list of names and type a reason. Everyone on the list gets a new card, and their old cards stop working. PINs stay the same.
3. Print on **A4 paper, not Letter**, at **100% scale**. One sheet holds 10 cards, with cut lines.
4. Check the printed cards before you press **Done**. After that, the same cards cannot be printed again. You would have to make new ones.

Try it with one made-up person first. Two people with the same name and position get cards that look the same, so hand those out carefully.

## Schedules and attendance

1. On the **Officer** page, press **Schedule** beside a name, or tick several people and press **Set schedule**. Someone with no schedule set has Monday to Friday, 8:00 AM to 5:00 PM, with a break from 12:00 PM to 1:00 PM.
2. Press **Attendance** to see a day: who is on time, late, absent, or working outside their regular schedule.
3. **Change duty** gives or removes duty for one date, with a reason. **Note** adds a short note to a person's day.

A day off never stops a scan. More in the [phase 2 report](docs/phase-2-report.md).

## Monthly DTR (Form 48)

Press **DTR** on the Officer page, choose a month and people, then **Make PDF**. Each person gets an A4 page with two copies of the form. Special days, undertime and the PDF have had no automated tests and no review: check the figures by hand and compare the layout with the barangay's own form. The approver approves a month on the same page; an approved DTR shows their name.

## Station device

Set the screen of the station device never to sleep. A sleeping screen stops the camera.

## Trial on a phone or tablet

The screens are designed for tablets and laptops.

1. Use only the main https address. Not `localhost`, not a preview address.
2. Install the app first (Add to Home Screen). Open the installed app once while online.
3. First check that **Print** works on the iPhone. Use one made-up person. Printing is untested on iPhone and may do nothing in the Home Screen app.
4. If it works, register, print and scan in that same installed app.
5. If Print does nothing, do the whole trial in one Safari tab instead, or on the laptop.

## Test

Run this once, before the browser tests:

```
npx playwright install chromium
```

Then:

```
npm test        # logic tests
npm run e2e     # browser tests (starts its own server)
```

Node.js 22.12 or newer is needed.

## Updates

When a new version is deployed, the station keeps running the old one. There is no update button. This way an update never interrupts a clock-in.

To update the station:

1. While online, open the app and wait a minute.
2. Close it and every other tab of this site, then open it again.

Reloading the page is not enough.

## Deploy on Vercel

Import the GitHub repository in Vercel and use:

- Framework preset: **Vite**
- Build command: `npm run build`
- Output directory: `dist`
- Environment variables: none (`.env.production` holds the public project address and publishable key)

`vercel.json` only stops the browser from keeping old copies of `sw.js`, `registerSW.js` and the manifest.
