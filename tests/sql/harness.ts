import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const SUPABASE_DIR = new URL('../../supabase/', import.meta.url)

/**
 * What a new Supabase project already has before our files run.
 * `dashboard` stands for Supabase's own `postgres` role: the SQL Editor uses it and it is not a superuser.
 * New tables, sequences and functions are open to the API roles by default, so a forgotten revoke fails a test.
 */
const SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role supabase_auth_admin nologin;
  create role dashboard nologin bypassrls;

  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email varchar(255),
    is_sso_user boolean not null default false
  );
  create unique index users_email_partial_key on auth.users (email) where is_sso_user = false;
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role, supabase_auth_admin, dashboard;
  grant all on auth.users to supabase_auth_admin, dashboard;

  grant usage on schema public to anon, authenticated, service_role;
  grant all on schema public to dashboard;
  alter default privileges for role dashboard in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges for role dashboard in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges for role dashboard in schema public grant all on functions to anon, authenticated, service_role;
`

export type Row = Record<string, unknown>

export interface TestDb {
  /** One statement as a signed-in user (their ID), or as `'anon'`, through the same grants the app gets. */
  as(who: string, sql: string, params?: unknown[]): Promise<Row[]>
  /** One statement as a named database role, with no signed-in user. `dashboard` is the SQL Editor. */
  asRole(role: 'dashboard' | 'supabase_auth_admin' | 'service_role', sql: string, params?: unknown[]): Promise<Row[]>
  /** Adds an account the way the Authentication page does, and returns its ID. */
  addUser(email: string): Promise<string>
  /** Runs every file in supabase/migrations, in order, as the SQL Editor does. */
  applyMigrations(): Promise<void>
  close(): Promise<void>
}

export async function startDb(): Promise<TestDb> {
  const pg = await PGlite.create()
  await pg.exec(SUPABASE)

  async function run(role: string, claims: string, sql: string, params: unknown[] = []): Promise<Row[]> {
    return pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims])
      await tx.exec(`set local role ${role}`)
      return (await tx.query<Row>(sql, params)).rows
    })
  }

  const db: TestDb = {
    as: (who, sql, params) =>
      who === 'anon'
        ? run('anon', JSON.stringify({ role: 'anon' }), sql, params)
        : run('authenticated', JSON.stringify({ sub: who, role: 'authenticated' }), sql, params),
    asRole: (role, sql, params) => run(role, '', sql, params),
    async addUser(email) {
      const rows = await run('supabase_auth_admin', '', 'insert into auth.users (email) values ($1) returning id', [email])
      return rows[0].id as string
    },
    async applyMigrations() {
      const dir = new URL('migrations/', SUPABASE_DIR)
      for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
        const sql = readFileSync(new URL(file, dir), 'utf8')
        await pg.transaction(async (tx) => {
          await tx.exec('set local role dashboard')
          await tx.exec(sql)
        })
      }
    },
    close: () => pg.close(),
  }
  await db.applyMigrations()
  return db
}

/** The SQL blocks of SETUP.md, in order, so the guide is tested too. */
export function setupSql(): string[] {
  const text = readFileSync(new URL('SETUP.md', SUPABASE_DIR), 'utf8')
  return [...text.matchAll(/```sql\r?\n([\s\S]*?)```/g)].map((m) => m[1].trim())
}
