import { expect, test, type Page } from '@playwright/test'
import type { Duty } from '../src/core/db'
import { heading, idbAll, message, registerWithTestCard, scanToPin, startAt8am, tapPin } from './helpers'

const MONDAY = '2026-12-21'
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
const dialog = (page: Page) => page.getByRole('dialog')
const field = (page: Page, name: string) => dialog(page).getByLabel(name, { exact: true })
const dateField = (page: Page) => page.getByLabel('Date', { exact: true })
const tags = (page: Page, name: string) => row(page, name).getByTestId('label')

interface Seed { name: string; position?: string; registered?: string; scans?: string[]; duty?: Duty | null; reason?: string; note?: string }

/** Saves people, and their duty change, note and scans on one date, through the app's own functions. Times are Philippine. */
async function seed(page: Page, people: Seed[], date = MONDAY) {
  await page.waitForFunction(() => '__core' in window)
  await page.evaluate(
    async ({ people, date }) => {
      const { db, registerPerson, changeDuty, setNote, clockIn } = window.__core
      for (const p of people) {
        const registered = new Date(`${p.registered ?? '2026-12-01'}T07:00:00+08:00`)
        const { person, token, tempPin } = await registerPerson(db, { name: p.name, position: p.position ?? 'Tanod', personType: 'tanod' }, registered)
        if (p.duty !== undefined) await changeDuty(db, [person.id], date, p.duty, p.reason ?? 'test', new Date())
        if (p.note) await setNote(db, person.id, date, p.note, new Date())
        const pin = tempPin === '2468' ? '1357' : '2468'
        for (const [i, time] of (p.scans ?? []).entries()) {
          const at = new Date(`${date}T${time}:00+08:00`)
          const r = await clockIn(db, i ? { token, pin } : { token, pin: tempPin, newPin: pin }, () => at)
          if (r.kind !== 'recorded') throw new Error(r.kind)
        }
      }
    },
    { people, date },
  )
}

/** The page clock starts at this Philippine time, and the officer page is open. */
async function openOfficerAt(page: Page, time: string, date = MONDAY) {
  await page.clock.install({ time: new Date(`${date}T${time}:00+08:00`) })
  await page.goto('/#/officer')
}

async function openAttendance(page: Page, day = 'Monday, December 21, 2026') {
  await page.getByRole('button', { name: 'Attendance', exact: true }).click()
  await expect(heading(page, day)).toBeVisible()
}

const comeBack = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))

test('a scan on a day off shows the note at the station and in the list', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-20T08:00:00+08:00') }) // a Sunday
  const tempPin = await registerWithTestCard(page)
  await scanToPin(page)
  await tapPin(page, tempPin)
  const pin = tempPin === '2468' ? '1357' : '2468'
  await expect(heading(page, 'Choose a new PIN')).toBeVisible()
  await tapPin(page, pin)
  await expect(heading(page, 'Enter the new PIN again')).toBeVisible()
  await tapPin(page, pin)
  await expect(message(page, /Maria Santos: AM arrival 8:0\d AM\s*Not on your schedule today\.$/)).toBeVisible()

  await page.goto('/#/officer')
  await openAttendance(page, 'Sunday, December 20, 2026')
  await expect(tags(page, 'Maria Santos')).toHaveText(['Not on regular schedule'])
  await expect(row(page, 'Maria Santos')).toContainText('No duty')
  await expect(row(page, 'Maria Santos')).toContainText(/AM arrival\s*8:0\d AM/)
  await expect(heading(page, 'No duty')).toHaveCount(0) // nobody in the group of people who are off
})

test('late, left early, absent, not in yet, missing and on time, with the times beside them', async ({ page }) => {
  await openOfficerAt(page, '17:30')
  const evening: Duty = [{ start: '14:00', end: '22:00' }]
  await seed(page, [
    { name: 'Ana Reyes', scans: ['07:55', '12:01', '12:58', '17:02'] },
    { name: 'Berto Cruz', scans: ['08:12', '12:00', '13:00', '16:45'] },
    { name: 'Carla Santos' },
    { name: 'Dino Ramos', duty: evening, reason: 'Swapped with Elena' },
    { name: 'Elena Flores', scans: ['08:00', '12:00', '13:00'] },
    { name: 'Fe Navarro', duty: null, reason: 'Holiday' },
  ])
  await openAttendance(page)
  await expect(tags(page, 'Ana Reyes')).toHaveText(['On time'])
  await expect(row(page, 'Ana Reyes')).toContainText('8:00 AM to 12:00 PM, 1:00 PM to 5:00 PM')
  await expect(tags(page, 'Berto Cruz')).toHaveText(['Late 12 min', 'Left early 15 min'])
  await expect(tags(page, 'Carla Santos')).toHaveText(['Absent'])
  await expect(tags(page, 'Dino Ramos')).toHaveText(['Not in yet'])
  await expect(tags(page, 'Elena Flores')).toHaveText(['Missing: PM departure'])
  for (const t of [/AM arrival\s*8:00 AM/, /AM departure\s*12:00 PM/, /PM arrival\s*1:00 PM/]) await expect(row(page, 'Elena Flores')).toContainText(t)
  // a day off with no scans comes last, under its own heading
  await expect(heading(page, 'No duty')).toBeVisible()
  await expect(page.getByRole('listitem').last()).toContainText('Fe Navarro')
  await expect(row(page, 'Fe Navarro')).toContainText('Holiday')
  await expect(tags(page, 'Fe Navarro')).toHaveCount(0)
})

test('assigned duty on a day off shows the label and the reason, and stays after a reload', async ({ page }) => {
  await openOfficerAt(page, '08:30', '2026-12-20')
  await seed(page, [{ name: 'Ana Reyes', scans: ['08:05'] }, { name: 'Berto Cruz' }], '2026-12-20')
  await openAttendance(page, 'Sunday, December 20, 2026')
  await page.getByRole('button', { name: 'Change duty for Ana Reyes' }).click()
  await expect(dialog(page).getByRole('heading', { name: 'Ana Reyes' })).toBeVisible()
  await expect(dialog(page)).toContainText('Sunday, December 20, 2026')
  await expect(dialog(page)).toContainText('Current duty: No duty')

  // nothing is saved while something is wrong
  await field(page, 'Break end').fill('11:00')
  await dialog(page).getByRole('button', { name: 'Change duty' }).click()
  await expect(dialog(page).getByRole('alert')).toHaveText([
    'The break must end after it starts and fit inside the duty hours.',
    'Enter a reason.',
  ])
  await expect(field(page, 'Start')).toBeFocused()
  expect(await idbAll(page, 'dutyChanges')).toHaveLength(0)

  await field(page, 'Break').uncheck()
  await field(page, 'End').fill('16:00')
  await field(page, 'Reason').fill('Covered for Juan')
  await dialog(page).getByRole('button', { name: 'Change duty' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Change duty for Ana Reyes' })).toBeFocused()
  const check = async () => {
    await expect(tags(page, 'Ana Reyes')).toHaveText(['Late 5 min', 'Not on regular schedule'])
    await expect(row(page, 'Ana Reyes')).toContainText('8:00 AM to 4:00 PM')
    await expect(row(page, 'Ana Reyes')).toContainText('Covered for Juan')
  }
  await check()
  await page.reload()
  await openAttendance(page, 'Sunday, December 20, 2026')
  await check()
  expect(await idbAll(page, 'dutyChanges')).toMatchObject([{ date: '2026-12-20', duty: [{ start: '08:00', end: '16:00' }], reason: 'Covered for Juan' }])
})

test('duty can be taken off for one day, with a reason', async ({ page }) => {
  await openOfficerAt(page, '08:00')
  await seed(page, [{ name: 'Ana Reyes' }, { name: 'Berto Cruz' }])
  await openAttendance(page)
  await page.getByRole('button', { name: 'Change duty for Ana Reyes' }).click()
  await expect(dialog(page)).toContainText('Current duty: 8:00 AM to 12:00 PM, 1:00 PM to 5:00 PM')
  await field(page, 'No duty this day').check()
  await expect(field(page, 'Start')).toHaveCount(0)
  await field(page, 'Reason').fill('On leave')
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.getByRole('listitem').last()).toContainText('Ana Reyes')
  await expect(row(page, 'Ana Reyes')).toContainText('On leave')
  expect(await idbAll(page, 'dutyChanges')).toMatchObject([{ date: MONDAY, duty: null, reason: 'On leave' }])
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY') // the focus is not lost with the moved row
})

test('a note stays after a reload, and empty text clears it', async ({ page }) => {
  await openOfficerAt(page, '08:00')
  await seed(page, [{ name: 'Ana Reyes' }])
  await openAttendance(page)
  await page.getByRole('button', { name: 'Note for Ana Reyes' }).click()
  await field(page, 'Note').fill('Attending a seminar')
  await dialog(page).getByRole('button', { name: 'Save note' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(row(page, 'Ana Reyes')).toContainText('Attending a seminar')
  await page.reload()
  await openAttendance(page)
  await expect(row(page, 'Ana Reyes')).toContainText('Attending a seminar')
  await page.getByRole('button', { name: 'Note for Ana Reyes' }).click()
  await expect(field(page, 'Note')).toHaveValue('Attending a seminar')
  await field(page, 'Note').fill('')
  await dialog(page).getByRole('button', { name: 'Save note' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(row(page, 'Ana Reyes')).not.toContainText('Attending a seminar')

  // saving an empty note where there is none adds nothing
  await page.getByRole('button', { name: 'Note for Ana Reyes' }).click()
  await dialog(page).getByRole('button', { name: 'Save note' }).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(await idbAll(page, 'notes')).toHaveLength(2)
})

test('other days from the keyboard and the date field', async ({ page }) => {
  await openOfficerAt(page, '08:00')
  await seed(page, [{ name: 'Ana Reyes', registered: '2026-12-18' }])
  await openAttendance(page)
  await expect(dateField(page)).toHaveValue(MONDAY)
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Not in yet'])
  const next = page.getByRole('button', { name: 'Next day' })
  await next.focus()
  await page.keyboard.press('Enter')
  const day = heading(page, 'Tuesday, December 22, 2026')
  await expect(day).toBeVisible()
  await expect(day).toHaveAttribute('aria-live', 'polite')
  await expect(next).toBeFocused()
  await expect(dateField(page)).toHaveValue('2026-12-22')
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Scheduled'])

  await dateField(page).fill('2026-12-18')
  await expect(heading(page, 'Friday, December 18, 2026')).toBeVisible()
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Added this day'])
  await page.getByRole('button', { name: 'Previous day' }).focus()
  await page.keyboard.press('Space')
  await expect(heading(page, 'Thursday, December 17, 2026')).toBeVisible()
  await expect(page.getByText('No one had been added yet on this day.')).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(0)

  // an unfinished date changes nothing, and the field goes back to the day shown
  await dateField(page).fill('')
  await expect(heading(page, 'Thursday, December 17, 2026')).toBeVisible()
  await dateField(page).blur()
  await expect(dateField(page)).toHaveValue('2026-12-17')
})

test('after midnight, today moves to the new date, and a chosen day stays', async ({ page }) => {
  await openOfficerAt(page, '17:30')
  await seed(page, [{ name: 'Ana Reyes' }])
  await openAttendance(page)
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Absent'])
  await page.clock.setSystemTime(new Date('2026-12-22T07:00:00+08:00'))
  await comeBack(page)
  await expect(heading(page, 'Tuesday, December 22, 2026')).toBeVisible()
  await expect(dateField(page)).toHaveValue('2026-12-22')
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Not in yet'])

  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Absent'])
  await page.clock.setSystemTime(new Date('2026-12-23T07:00:00+08:00'))
  await comeBack(page)
  await expect(heading(page, 'Monday, December 21, 2026')).toBeVisible()
})

test('the list is read again when the page becomes visible', async ({ page }) => {
  await openOfficerAt(page, '08:30')
  await seed(page, [{ name: 'Ana Reyes' }])
  await openAttendance(page)
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Not in yet'])
  await seed(page, [{ name: 'Berto Cruz', scans: ['08:00'] }])
  await expect(row(page, 'Berto Cruz')).toHaveCount(0)
  await comeBack(page)
  await expect(tags(page, 'Berto Cruz')).toHaveText(['On time'])
})

test('a slow list never shows under another date', async ({ page }) => {
  await openOfficerAt(page, '17:30')
  await seed(page, [{ name: 'Ana Reyes', scans: ['08:12', '12:00', '13:00', '17:00'] }])
  await openAttendance(page)
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Late 12 min'])
  // another writer keeps the notes store, which every list reads, until it is released
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('barangay-dtr')
        open.onsuccess = () => {
          const store = open.result.transaction('notes', 'readwrite').objectStore('notes')
          const w = window as unknown as { release?: boolean }
          const hold = (): void => {
            store.count().onsuccess = () => (w.release ? open.result.close() : hold())
          }
          hold()
          resolve()
        }
      }),
  )
  await page.getByRole('button', { name: 'Next day' }).click()
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(heading(page, 'Wednesday, December 23, 2026')).toBeVisible()
  await expect(page.getByText('Loading…')).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(0)
  await page.evaluate(() => void ((window as unknown as { release?: boolean }).release = true))
  await expect(tags(page, 'Ana Reyes')).toHaveText(['Scheduled'])
  await expect(heading(page, 'Wednesday, December 23, 2026')).toBeVisible()
})

test('People and Attendance switch screens', async ({ page }) => {
  await startAt8am(page)
  await page.goto('/#/officer')
  const people = page.getByRole('button', { name: 'People', exact: true })
  const attendance = page.getByRole('button', { name: 'Attendance', exact: true })
  await expect(people).toHaveAttribute('aria-current', 'page')
  await openAttendance(page)
  await expect(attendance).toHaveAttribute('aria-current', 'page')
  await expect(heading(page, 'Attendance')).toBeFocused()
  await people.click()
  await expect(heading(page, 'People')).toBeFocused()
  await page.getByRole('button', { name: 'Add person' }).click()
  await expect(attendance).toHaveCount(0)
})

test('works offline', async ({ page, context }) => {
  await openOfficerAt(page, '08:30')
  await seed(page, [{ name: 'Ana Reyes', scans: ['08:00'] }])
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()
  await openAttendance(page)
  await expect(tags(page, 'Ana Reyes')).toHaveText(['On time'])
  await page.getByRole('button', { name: 'Note for Ana Reyes' }).click()
  await field(page, 'Note').fill('No internet today')
  await dialog(page).getByRole('button', { name: 'Save note' }).click()
  await expect(row(page, 'Ana Reyes')).toContainText('No internet today')
})

for (const [width, height] of [[390, 844], [768, 1024], [1280, 800]]) {
  test(`at ${width} px wide nothing scrolls sideways or is cut off`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openOfficerAt(page, '17:30')
    await seed(page, [
      { name: 'Ana Reyes', scans: ['08:12', '12:00', '13:00'], note: `Long${'word'.repeat(30)}` },
      { name: 'Maria Concepcion Dela Cruz-Villanueva', position: 'Barangay Health Worker Coordinator', scans: ['08:12', '11:50', '13:20', '16:00'] },
    ])
    await openAttendance(page)
    await expect(page.getByRole('listitem')).toHaveCount(2)
    const fits = (el: Element) => el.scrollWidth <= el.clientWidth
    expect(await page.locator('html').evaluate(fits)).toBe(true)
    expect(await page.locator('li, li *:not(svg *)').evaluateAll((all) => all.filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).length)).toBe(0)
    await page.getByRole('button', { name: 'Change duty for Ana Reyes' }).click()
    expect(await dialog(page).evaluate(fits)).toBe(true)
    const reason = (await field(page, 'Reason').boundingBox())!
    for (const name of ['Start', 'End', 'Break start', 'Break end']) {
      const box = (await field(page, name).boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(140) // room for 08:00 AM and the clock icon
      expect(box.x + box.width).toBeLessThanOrEqual(reason.x + reason.width + 1)
    }
  })
}
