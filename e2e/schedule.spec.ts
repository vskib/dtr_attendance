import { expect, test, type Page } from '@playwright/test'
import { idbAll, register, startAt8am } from './helpers'

// startAt8am: today is Monday, December 21, 2026 in the Philippines, and still Sunday in the browser's own time zone
const TODAY = '2026-12-21'
const OFFICE = [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '17:00' }]
const DEFAULT_WEEK = [null, OFFICE, OFFICE, OFFICE, OFFICE, OFFICE, null]
const LATE = [{ start: '14:00', end: '22:00' }]

const dialog = (page: Page) => page.getByRole('dialog')
const field = (page: Page, name: string) => dialog(page).getByLabel(name, { exact: true })
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Save schedule' })
const opener = (page: Page, name: string) => page.getByRole('button', { name: `Schedule for ${name}`, exact: true })

async function openFor(page: Page, name: string) {
  await opener(page, name).click()
  await expect(field(page, 'Monday')).toBeVisible()
}

/** Monday to Friday, 2:00 PM to 10:00 PM with no break. */
async function setLateMonday(page: Page) {
  await field(page, 'Monday break').uncheck()
  await field(page, 'Monday start').fill('14:00')
  await field(page, 'Monday end').fill('22:00')
}

async function idOf(page: Page, name: string) {
  return (await idbAll(page, 'people')).find((p) => p.name === name)!.id
}

test.beforeEach(async ({ page }) => {
  await startAt8am(page)
  await page.goto('/#/officer')
  for (const name of ['Ana Reyes', 'Berto Cruz', 'Carla Santos']) {
    await register(page, name, 'Tanod')
    await page.getByRole('button', { name: 'Done' }).click()
  }
  await expect(page.getByRole('listitem')).toHaveCount(3)
})

test("one person's week is saved and shown again on reopening", async ({ page }) => {
  await openFor(page, 'Ana Reyes')
  await expect(dialog(page).getByRole('heading', { name: 'Ana Reyes' })).toBeVisible()
  await expect(dialog(page).getByText('Past days keep their old schedule.')).toBeVisible()
  await expect(dialog(page).getByText('Already saved')).toHaveCount(0)
  await expect(field(page, 'Applies from')).toHaveValue(TODAY)
  await expect(field(page, 'Applies from')).toHaveAttribute('min', TODAY)
  await expect(field(page, 'Applies from')).toBeFocused()
  await expect(dialog(page).getByRole('checkbox', { name: /day$/ })).toHaveCount(7)
  await expect(dialog(page).getByRole('checkbox', { name: /day$/ }).first()).toHaveAccessibleName('Monday')
  await expect(field(page, 'Monday start')).toHaveValue('08:00')
  await expect(field(page, 'Monday break start')).toHaveValue('12:00')
  await expect(field(page, 'Monday break end')).toHaveValue('13:00')
  await expect(field(page, 'Monday end')).toHaveValue('17:00')
  await expect(field(page, 'Saturday')).not.toBeChecked()
  await expect(field(page, 'Saturday start')).toHaveCount(0)

  await setLateMonday(page)
  await field(page, 'Tuesday').uncheck()
  await field(page, 'Sunday').check()
  await dialog(page).getByRole('button', { name: 'Copy Monday to all ticked days' }).click()
  await field(page, 'Friday start').fill('15:30')
  await save(page).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(opener(page, 'Ana Reyes')).toBeFocused()

  const week = [LATE, LATE, null, LATE, LATE, [{ start: '15:30', end: '22:00' }], null] // Sunday first
  const id = await idOf(page, 'Ana Reyes')
  expect(await idbAll(page, 'schedules')).toMatchObject([{ personId: id, from: TODAY, week }])
  expect((await idbAll(page, 'audit')).filter((a) => a.action === 'schedule_set')).toMatchObject([{ personId: id, reason: `from ${TODAY}` }])

  await page.reload()
  await openFor(page, 'Ana Reyes')
  await expect(field(page, 'Sunday start')).toHaveValue('14:00')
  await expect(field(page, 'Monday break')).not.toBeChecked()
  await expect(field(page, 'Monday break start')).toHaveCount(0)
  await expect(field(page, 'Tuesday')).not.toBeChecked()
  await expect(field(page, 'Friday start')).toHaveValue('15:30')
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
  await openFor(page, 'Berto Cruz')
  await expect(field(page, 'Monday start')).toHaveValue('08:00')
})

test('two ticked people, one hidden by the search: both are named and both are saved', async ({ page }) => {
  await page.getByLabel('Select Ana Reyes').check()
  await page.getByLabel('Select Berto Cruz').check()
  await page.getByLabel('Search by name').fill('ana')
  await page.getByRole('button', { name: 'Set schedule (2)' }).click()
  await expect(dialog(page).getByText('This replaces the schedule of everyone listed.')).toBeVisible()
  await expect(dialog(page).getByText('1 is not shown in your search.')).toBeVisible()
  const people = dialog(page).getByRole('list', { name: 'People who will get this schedule' }).getByRole('listitem')
  await expect(people).toHaveCount(2)
  await expect(people.filter({ hasText: 'Ana Reyes' })).not.toContainText('Not in search')
  await expect(people.filter({ hasText: 'Berto Cruz' })).toContainText('Not in search')
  await save(page).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'People' })).toBeFocused() // the button that opened it is gone
  await page.getByLabel('Search by name').fill('')
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)

  const rows = await idbAll(page, 'schedules')
  expect(rows.map((r) => r.personId).sort()).toEqual([await idOf(page, 'Ana Reyes'), await idOf(page, 'Berto Cruz')].sort())
  for (const r of rows) expect(r).toMatchObject({ from: TODAY, week: DEFAULT_WEEK })
})

test('one ticked person hidden by the search starts from their own week and is marked', async ({ page }) => {
  await openFor(page, 'Berto Cruz')
  await setLateMonday(page)
  await save(page).click()
  await page.getByLabel('Select Berto Cruz').check()
  await page.getByLabel('Search by name').fill('ana')
  await page.getByRole('button', { name: 'Set schedule (1)' }).click()
  await expect(dialog(page).getByRole('listitem')).toContainText(['Berto Cruz'])
  await expect(dialog(page).getByText('1 is not shown in your search.')).toBeVisible()
  await expect(field(page, 'Monday start')).toHaveValue('14:00')
  await expect(dialog(page).getByText('This replaces the schedule of everyone listed.')).toHaveCount(0)
})

test('a problem is shown beside its day and nothing is saved', async ({ page }) => {
  await openFor(page, 'Ana Reyes')
  await field(page, 'Wednesday break').uncheck()
  await field(page, 'Wednesday end').fill('07:00')
  await field(page, 'Thursday break start').fill('14:00')
  await field(page, 'Friday start').fill('')
  await save(page).click()
  const alerts = dialog(page).getByRole('alert')
  await expect(alerts).toHaveText([
    'Each end time must be after its start time.',
    'The break must end after it starts and fit inside the duty hours.',
    'Enter each time as hours and minutes, such as 08:00.',
  ])
  await expect(field(page, 'Wednesday start')).toBeFocused()
  await expect(field(page, 'Wednesday end')).toHaveAccessibleDescription('Each end time must be after its start time.')
  await expect(field(page, 'Monday end')).not.toHaveAttribute('aria-invalid', 'true')
  expect(await idbAll(page, 'schedules')).toHaveLength(0)

  // an unticked day is not checked
  await field(page, 'Wednesday').uncheck()
  await field(page, 'Thursday').uncheck()
  await field(page, 'Friday').uncheck()
  await save(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(await idbAll(page, 'schedules')).toMatchObject([{ week: [null, OFFICE, OFFICE, null, null, null, null] }])
})

test('the start date must be given and cannot be in the past', async ({ page }) => {
  await openFor(page, 'Ana Reyes')
  await field(page, 'Applies from').fill('2026-12-20')
  await save(page).click()
  await expect(dialog(page).getByRole('alert')).toHaveText('Choose today or a later date.')
  await expect(field(page, 'Applies from')).toBeFocused()
  await field(page, 'Applies from').fill('')
  await save(page).click()
  await expect(dialog(page).getByRole('alert')).toHaveText('Choose today or a later date.')
  expect(await idbAll(page, 'schedules')).toHaveLength(0)
})

test('a week with no duty days can be saved', async ({ page }) => {
  await openFor(page, 'Ana Reyes')
  for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) await field(page, day).uncheck()
  await expect(dialog(page).getByRole('button', { name: 'Copy Monday to all ticked days' })).toBeDisabled()
  await save(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(await idbAll(page, 'schedules')).toMatchObject([{ week: Array(7).fill(null) }])
})

test('schedules already saved with a later start are shown, and follow the chosen date', async ({ page }) => {
  for (const [date, start] of [['2027-02-01', '09:00'], ['2027-01-04', '07:00']]) {
    await openFor(page, 'Ana Reyes')
    await field(page, 'Applies from').fill(date)
    await field(page, 'Monday start').fill(start)
    await save(page).click()
    await expect(dialog(page)).toHaveCount(0)
  }
  await openFor(page, 'Ana Reyes')
  const jan = dialog(page).getByText('Already saved: a different schedule starts on January 4, 2027.')
  const feb = dialog(page).getByText('Already saved: a different schedule starts on February 1, 2027.')
  await expect(jan).toBeVisible()
  await expect(feb).toBeVisible()
  await expect(field(page, 'Monday start')).toHaveValue('08:00')

  // nothing typed yet, so the form follows the date
  await field(page, 'Applies from').fill('2027-01-11')
  await expect(field(page, 'Monday start')).toHaveValue('07:00')
  await expect(jan).toHaveCount(0)
  await expect(feb).toBeVisible()

  // typed times stay when the date changes
  await field(page, 'Tuesday start').fill('10:15')
  await field(page, 'Applies from').fill('2027-02-01')
  await expect(feb).toHaveCount(0)
  await expect(field(page, 'Tuesday start')).toHaveValue('10:15')
  await expect(field(page, 'Monday start')).toHaveValue('07:00')
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()

  await page.getByLabel('Select all').check()
  await page.getByRole('button', { name: 'Set schedule (3)' }).click()
  await expect(dialog(page).getByText('1 person already has a schedule that starts later.')).toBeVisible()
  await field(page, 'Applies from').fill('2027-03-01')
  await setLateMonday(page)
  await save(page).click()
  await expect(dialog(page)).toHaveCount(0)
  await page.getByLabel('Select all').check()
  await page.getByRole('button', { name: 'Set schedule (3)' }).click()
  await expect(dialog(page).getByText('3 people already have a schedule that starts later.')).toBeVisible()
})

test('Schedule on a row leaves the ticked people ticked', async ({ page }) => {
  await page.getByLabel('Select Berto Cruz').check()
  await openFor(page, 'Ana Reyes')
  await save(page).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.getByLabel('Select Berto Cruz')).toBeChecked()
})

test('works with the keyboard only', async ({ page }) => {
  await opener(page, 'Ana Reyes').focus()
  await page.keyboard.press('Enter')
  await expect(field(page, 'Applies from')).toBeFocused()
  await expect(field(page, 'Monday')).toBeVisible()
  const tabTo = async (name: string) => {
    const target = field(page, name)
    for (let i = 0; i < 120 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(target).toBeFocused()
    // not behind the bar with the Save button
    const box = (await target.boundingBox())!
    const bar = (await save(page).boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y)
  }
  await tabTo('Monday break')
  await page.keyboard.press('Space')
  await page.keyboard.press('Shift+Tab') // back into Monday end, at its last part
  await tabTo('Tuesday')
  await page.keyboard.press('Space')
  await tabTo('Wednesday start')
  await page.keyboard.type('0930AM')
  await tabTo('Sunday')
  await page.keyboard.press('Space')
  await expect(field(page, 'Sunday')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(opener(page, 'Ana Reyes')).toBeFocused()
  expect(await idbAll(page, 'schedules')).toHaveLength(0)

  await page.keyboard.press('Enter')
  await expect(field(page, 'Monday')).toBeVisible()
  await tabTo('Wednesday start')
  await page.keyboard.type('0930AM')
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toHaveCount(0)
  await expect(opener(page, 'Ana Reyes')).toBeFocused()
  const wednesday = [{ start: '09:30', end: '12:00' }, OFFICE[1]]
  expect(await idbAll(page, 'schedules')).toMatchObject([{ week: [null, OFFICE, OFFICE, wednesday, OFFICE, OFFICE, null] }])
})

test('while saving, Esc and Cancel are refused and a double click saves once', async ({ page }) => {
  await openFor(page, 'Ana Reyes')
  // holds the save open: another writer keeps the schedules store until it is released
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('barangay-dtr')
        open.onsuccess = () => {
          const store = open.result.transaction('schedules', 'readwrite').objectStore('schedules')
          const w = window as unknown as { release?: boolean }
          const hold = (): void => {
            store.count().onsuccess = () => (w.release ? open.result.close() : hold())
          }
          hold()
          resolve()
        }
      }),
  )
  await save(page).dblclick()
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeVisible()
  await page.evaluate(() => void ((window as unknown as { release?: boolean }).release = true))
  await expect(dialog(page)).toHaveCount(0)
  expect(await idbAll(page, 'schedules')).toHaveLength(1)
})

test('a failed save says so, keeps the form and saves nothing', async ({ page }) => {
  await openFor(page, 'Ana Reyes')
  await setLateMonday(page)
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = () => {
      throw new Error('disk')
    }
  })
  await save(page).click()
  await expect(dialog(page).getByRole('alert')).toHaveText('Something went wrong. Nothing was saved. Please try again.')
  await expect(field(page, 'Monday start')).toHaveValue('14:00')
  expect(await idbAll(page, 'schedules')).toHaveLength(0)
})

for (const [width, height] of [[390, 844], [768, 1024], [1280, 800]]) {
  test(`at ${width} px wide nothing scrolls sideways and Save is in view`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.getByLabel('Select all').check()
    const fits = (el: Element) => el.scrollWidth <= el.clientWidth
    expect(await page.locator('html').evaluate(fits)).toBe(true)
    await page.getByRole('button', { name: 'Set schedule (3)' }).click()
    await expect(field(page, 'Monday')).toBeVisible()
    expect(await dialog(page).evaluate(fits)).toBe(true)
    expect(await page.locator('html').evaluate(fits)).toBe(true)
    for (const name of ['Monday start', 'Monday end', 'Monday break start', 'Monday break end']) {
      const box = (await field(page, name).boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(130) // room for 08:00 AM and the clock icon
      expect(box.x + box.width).toBeLessThanOrEqual(width)
    }
    // no label runs out of its own box into the next field
    expect(await dialog(page).locator('.day label').evaluateAll((all) => all.filter((l) => l.scrollWidth > l.clientWidth).length)).toBe(0)
    await expect(save(page)).toBeInViewport({ ratio: 1 })
  })
}
