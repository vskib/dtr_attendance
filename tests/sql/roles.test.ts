import { afterEach, beforeEach, expect, test } from 'vitest'
import { setupSql, startDb, type Row, type TestDb } from './harness'

const MAKE_APPROVER = `insert into public.staff_roles (user_id, role, full_name) values ($1, 'approver', $2)`
const SET = 'select public.set_officer(target_email => $1, full_name => $2, active => $3)'
const DENIED = /permission denied/
const NOT_APPROVER = /Only an approver can do this/
const LAST = /last active approver cannot be removed/

let db: TestDb
let captain: string // approver
let clerk: string // officer
let stranger: string // a valid account with no role

beforeEach(async () => {
  db = await startDb()
  captain = await db.addUser('captain@example.com')
  clerk = await db.addUser('Clerk@Example.com')
  stranger = await db.addUser('stranger@example.com')
  await db.asRole('dashboard', MAKE_APPROVER, [captain, 'Ana Captain'])
  await db.as(captain, SET, ['clerk@example.com', 'Ben Clerk', true])
})
afterEach(() => db.close())

const roles = (who: string) => db.as(who, 'select * from public.my_roles() order by role')
const officers = () => db.as(captain, 'select * from public.list_officers()')
const history = () => db.asRole('dashboard', 'select * from public.role_history order by id')
const approvers = () => db.asRole('dashboard', `select user_id from public.staff_roles where role = 'approver' and active`)

async function failure(work: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await work
  } catch (e) {
    const { code, message } = e as { code: string; message: string }
    return { code, message }
  }
  throw new Error('expected an error')
}

// --- who sees what ---

test('a signed-in person gets their own roles, with the name', async () => {
  expect(await roles(captain)).toEqual([{ role: 'approver', full_name: 'Ana Captain' }])
  expect(await roles(clerk)).toEqual([{ role: 'officer', full_name: 'Ben Clerk' }])
})

test('a stranger gets no roles', async () => {
  expect(await roles(stranger)).toEqual([])
})

test('nobody (not signed in) cannot call any function', async () => {
  await expect(roles('anon')).rejects.toThrow(DENIED)
  await expect(db.as('anon', 'select * from public.list_officers()')).rejects.toThrow(DENIED)
  await expect(db.as('anon', SET, ['stranger@example.com', 'X', true])).rejects.toThrow(DENIED)
})

test('nobody can read or write the tables directly, not even an approver', async () => {
  for (const who of ['anon', stranger, clerk, captain]) {
    for (const table of ['staff_roles', 'role_history']) {
      await expect(db.as(who, `select * from public.${table}`)).rejects.toThrow(DENIED)
      await expect(db.as(who, `delete from public.${table}`)).rejects.toThrow(DENIED)
      await expect(db.as(who, `truncate public.${table}`)).rejects.toThrow(DENIED)
      await expect(db.as(who, `update public.${table} set changed_by = null`)).rejects.toThrow(DENIED)
    }
    await expect(
      db.as(who, `insert into public.staff_roles (user_id, role, full_name) values ($1, 'approver', 'X')`, [stranger]),
    ).rejects.toThrow(DENIED)
    await expect(
      db.as(who, `insert into public.role_history (action, user_id, changed_at) values ('INSERT', $1, now())`, [stranger]),
    ).rejects.toThrow(DENIED)
  }
})

test('row-level security still hides and protects the rows if a grant is given back by mistake', async () => {
  await db.asRole('dashboard', 'grant all on public.staff_roles, public.role_history to anon, authenticated')
  for (const who of ['anon', stranger, clerk]) {
    expect(await db.as(who, 'select * from public.staff_roles')).toEqual([])
    expect(await db.as(who, 'select * from public.role_history')).toEqual([])
    expect(await db.as(who, `update public.staff_roles set role = 'approver' returning *`)).toEqual([])
    await expect(
      db.as(who, `insert into public.staff_roles (user_id, role, full_name) values ($1, 'approver', 'X')`, [stranger]),
    ).rejects.toThrow(/row-level security/)
  }
})

test('every table has row-level security, and the API roles hold only the three functions', async () => {
  const open = await db.asRole('dashboard', `
    select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`)
  expect(open).toEqual([])

  const grants = await db.asRole('dashboard', `
    select r.rolname || ' ' || c.relname as held
    from pg_class c cross join (values ('anon'), ('authenticated'), ('service_role')) r(rolname)
    where c.relnamespace = 'public'::regnamespace and (
      (c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r.rolname, c.oid, 'select, insert, update, delete, truncate, references, trigger'))
      or (c.relkind = 'S' and has_sequence_privilege(r.rolname, c.oid, 'usage, select, update')))`)
  expect(grants).toEqual([])

  const callable = await db.asRole('dashboard', `
    select r.rolname || ' ' || p.proname as held
    from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) r(rolname)
    where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.rolname, p.oid, 'execute')
    order by 1`)
  expect(callable.map((r) => r.held)).toEqual([
    'authenticated list_officers',
    'authenticated my_roles',
    'authenticated set_officer',
  ])
})

test('every function has an empty search path', async () => {
  const rows = await db.asRole('dashboard', `
    select proname from pg_proc
    where pronamespace = 'public'::regnamespace and not coalesce(proconfig, '{}') @> array['search_path=""']`)
  expect(rows).toEqual([])
})

// --- adding and removing officers ---

test('an approver sees the officers with their email', async () => {
  const rows = await officers()
  expect(rows).toEqual([
    { user_id: clerk, email: 'Clerk@Example.com', full_name: 'Ben Clerk', changed_at: expect.any(Date) },
  ])
})

test('an approver adds an officer by email, ignoring case and spaces, then removes and adds them back', async () => {
  await db.as(captain, SET, ['  STRANGER@example.com ', '  Cara New ', true])
  expect(await roles(stranger)).toEqual([{ role: 'officer', full_name: 'Cara New' }])

  await db.as(captain, SET, ['stranger@example.com', '', false])
  expect(await roles(stranger)).toEqual([])
  expect((await officers()).map((r) => r.full_name)).toEqual(['Ben Clerk'])

  await db.as(captain, SET, ['stranger@example.com', 'Cara Renamed', true])
  expect(await roles(stranger)).toEqual([{ role: 'officer', full_name: 'Cara Renamed' }])
})

test('clear errors for an unknown email, a missing name, a missing choice and a person who is not an officer', async () => {
  await expect(db.as(captain, SET, ['nobody@example.com', 'X', true])).rejects.toThrow(/No account uses that email/)
  await expect(db.as(captain, SET, [null, 'X', true])).rejects.toThrow(/No account uses that email/)
  await expect(db.as(captain, SET, ['stranger@example.com', '  ', true])).rejects.toThrow(/Enter the full name/)
  await expect(db.as(captain, SET, ['stranger@example.com', null, true])).rejects.toThrow(/Enter the full name/)
  await expect(db.as(captain, SET, ['stranger@example.com', 'x'.repeat(101), true])).rejects.toThrow(/100 letters/)
  await expect(db.as(captain, SET, ['clerk@example.com', 'Ben Clerk', null])).rejects.toThrow(/Choose whether to add or remove/)
  await expect(db.as(captain, SET, ['stranger@example.com', 'X', false])).rejects.toThrow(/is not an officer/)
  expect(await roles(clerk)).toHaveLength(1)
})

test('two accounts with the same email are refused instead of guessing', async () => {
  await db.asRole('supabase_auth_admin', `insert into auth.users (email, is_sso_user) values ('stranger@example.com', true)`)
  await expect(db.as(captain, SET, ['stranger@example.com', 'X', true])).rejects.toThrow(/More than one account/)
})

test('officers and strangers cannot change or list roles, and cannot learn which emails exist', async () => {
  for (const who of [clerk, stranger]) {
    const known = await failure(db.as(who, SET, ['captain@example.com', 'X', true]))
    const unknown = await failure(db.as(who, SET, ['nobody@example.com', 'X', true]))
    const empty = await failure(db.as(who, SET, [null, null, null]))
    expect(known).toEqual({ code: '42501', message: expect.stringMatching(NOT_APPROVER) })
    expect(unknown).toEqual(known)
    expect(empty).toEqual(known)
    await expect(db.as(who, 'select * from public.list_officers()')).rejects.toThrow(NOT_APPROVER)
  }
  expect(await roles(clerk)).toEqual([{ role: 'officer', full_name: 'Ben Clerk' }])
  expect(await roles(stranger)).toEqual([])
})

test('a removed approver and a removed officer lose their access at once', async () => {
  await db.asRole('dashboard', MAKE_APPROVER, [stranger, 'Dan Second'])
  await db.asRole('dashboard', `update public.staff_roles set active = false where user_id = $1`, [captain])
  await expect(db.as(captain, SET, ['clerk@example.com', 'X', true])).rejects.toThrow(NOT_APPROVER)
  await db.as(stranger, SET, ['clerk@example.com', '', false])
  expect(await roles(clerk)).toEqual([])
})

test('set_officer never gives or removes the approver role', async () => {
  await db.as(captain, SET, ['captain@example.com', 'Ana Captain', true])
  expect((await roles(captain)).map((r) => r.role)).toEqual(['approver', 'officer'])
  await db.as(captain, SET, ['captain@example.com', '', false])
  expect((await roles(captain)).map((r) => r.role)).toEqual(['approver'])
  await expect(db.as(captain, SET, ['captain@example.com', '', false])).rejects.toThrow(/is not an officer/)
  expect(await approvers()).toEqual([{ user_id: captain }])
})

// --- the last approver ---

test('the last active approver cannot be removed, by any path', async () => {
  const tries = [
    `update public.staff_roles set active = false where role = 'approver'`,
    `update public.staff_roles set role = 'officer' where role = 'approver'`,
    `delete from public.staff_roles where role = 'approver'`,
    `delete from auth.users where email = 'captain@example.com'`,
  ]
  for (const sql of tries) await expect(db.asRole('dashboard', sql), sql).rejects.toThrow(LAST)
  await expect(db.asRole('supabase_auth_admin', tries[3])).rejects.toThrow(LAST)
  await expect(db.asRole('dashboard', 'truncate public.staff_roles')).rejects.toThrow(/cannot be/)
  expect(await approvers()).toEqual([{ user_id: captain }])
  expect(await db.asRole('dashboard', 'select 1 from auth.users')).toHaveLength(3)
})

test('two approvers cannot both be removed in one statement, but one of them can', async () => {
  await db.asRole('dashboard', MAKE_APPROVER, [stranger, 'Dan Second'])
  await expect(db.asRole('dashboard', `update public.staff_roles set active = false where role = 'approver'`)).rejects.toThrow(LAST)
  await expect(db.asRole('dashboard', `delete from auth.users`)).rejects.toThrow(LAST)
  await db.asRole('dashboard', `update public.staff_roles set active = false where user_id = $1`, [captain])
  expect(await approvers()).toEqual([{ user_id: stranger }])
  await expect(db.asRole('dashboard', `delete from public.staff_roles where user_id = $1`, [stranger])).rejects.toThrow(LAST)
})

test('deleting an officer account on the Authentication page works and is recorded', async () => {
  await db.asRole('supabase_auth_admin', 'delete from auth.users where id = $1', [clerk])
  expect(await officers()).toEqual([])
  expect((await history()).at(-1)).toMatchObject({
    action: 'DELETE', user_id: clerk, old_state: { role: 'officer', active: true, full_name: 'Ben Clerk' }, new_state: null,
  })
})

// --- history ---

test('history keeps every change: who, what, old and new state, and when', async () => {
  await db.as(captain, SET, ['clerk@example.com', '', false])
  const officer = { user_id: clerk, role: 'officer', full_name: 'Ben Clerk' }
  expect((await history()).map(({ id: _, ...row }: Row) => row)).toEqual([
    { action: 'INSERT', user_id: captain, old_state: null, new_state: { user_id: captain, role: 'approver', active: true, full_name: 'Ana Captain' }, changed_by: null, changed_at: expect.any(Date) },
    { action: 'INSERT', user_id: clerk, old_state: null, new_state: { ...officer, active: true }, changed_by: captain, changed_at: expect.any(Date) },
    { action: 'UPDATE', user_id: clerk, old_state: { ...officer, active: true }, new_state: { ...officer, active: false }, changed_by: captain, changed_at: expect.any(Date) },
  ])
})

test('a made-up "changed by" or time is replaced by the real one', async () => {
  await db.asRole('dashboard', `update public.staff_roles set changed_by = $1, changed_at = '2001-01-01' where user_id = $2`, [stranger, clerk])
  const [row] = await db.asRole('dashboard', 'select changed_by, changed_at from public.staff_roles where user_id = $1', [clerk])
  expect(row.changed_by).toBeNull()
  expect((row.changed_at as Date).getFullYear()).toBeGreaterThan(2001)
})

test('history cannot be changed or emptied, even from the SQL Editor', async () => {
  const before = await history()
  for (const sql of ['update public.role_history set changed_by = null', 'delete from public.role_history', 'truncate public.role_history'])
    await expect(db.asRole('dashboard', sql), sql).rejects.toThrow(/cannot be/)
  expect(await history()).toEqual(before)
})

// --- the owner's steps ---

test('applying the file twice works, keeps the data and the protection', async () => {
  const before = await history()
  await db.applyMigrations()
  expect(await history()).toEqual(before)
  expect(await roles(clerk)).toHaveLength(1)
  await expect(db.as('anon', 'select * from public.my_roles()')).rejects.toThrow(DENIED)
  await expect(db.as(clerk, 'select * from public.staff_roles')).rejects.toThrow(DENIED)
  await db.as(captain, SET, ['clerk@example.com', '', false])
  expect(await history()).toHaveLength(before.length + 1)
})

test('the SQL in SETUP.md makes the first approver, can run twice, shows them, and replaces an approver', async () => {
  const fresh = await startDb()
  try {
    const [make, check, remove, ...rest] = setupSql()
    expect(rest).toEqual([])
    expect(await fresh.asRole('dashboard', make)).toEqual([]) // wrong email or no account yet: no row
    const id = await fresh.addUser('Captain@example.com')
    for (let i = 0; i < 2; i++) expect(await fresh.asRole('dashboard', make)).toHaveLength(1)
    const row = { email: 'Captain@example.com', role: 'approver', full_name: 'Full Name Here', active: true }
    expect(await fresh.asRole('dashboard', check)).toEqual([row])
    expect(await fresh.as(id, 'select * from public.my_roles()')).toEqual([{ role: 'approver', full_name: 'Full Name Here' }])

    const old = await fresh.addUser('old-captain@example.com')
    await fresh.asRole('dashboard', MAKE_APPROVER, [old, 'Old Captain'])
    expect(await fresh.asRole('dashboard', remove)).toEqual([{ role: 'approver', full_name: 'Old Captain', active: false }])
    expect(await fresh.as(old, 'select * from public.my_roles()')).toEqual([])
  } finally {
    await fresh.close()
  }
})
