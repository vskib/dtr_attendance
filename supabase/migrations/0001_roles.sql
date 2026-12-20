-- Who may use the officer page. Safe to run again: it keeps the data.
-- The steps for the project owner are in supabase/SETUP.md.
--
-- The app never touches the tables. It calls three functions, and each one checks the caller first:
--   my_roles()      any signed-in person, their own roles only
--   list_officers() approvers only
--   set_officer()   approvers only; gives or removes the officer role, never approver

create table if not exists public.staff_roles (
  user_id uuid not null references auth.users (id) on delete cascade, -- the guard below still refuses the last approver
  role text not null check (role in ('officer', 'approver')),
  active boolean not null default true,
  full_name text not null check (length(btrim(full_name)) between 1 and 100),
  changed_by uuid, -- empty: changed in the Supabase dashboard
  changed_at timestamptz not null default now(),
  primary key (user_id, role)
);

-- No link to auth.users, so history outlives a deleted account.
create table if not exists public.role_history (
  id bigint generated always as identity primary key,
  action text not null,
  user_id uuid not null,
  old_state jsonb,
  new_state jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

-- Two locks on the same door: no rights on the tables, and row-level security with no policy, which shows no rows.
alter table public.staff_roles enable row level security;
alter table public.role_history enable row level security;
revoke all on public.staff_roles, public.role_history from public, anon, authenticated, service_role;
revoke all on sequence public.role_history_id_seq from public, anon, authenticated, service_role;

-- Triggers ---------------------------------------------------------------

-- One role change at a time. Without this, two approvers removed at the same moment would each see the other as still active.
-- It runs before any row is locked, so waiting here cannot block the change it waits for.
create or replace function public.staff_roles_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(7301001);
  return null;
end $$;

create or replace function public.staff_roles_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.changed_by := auth.uid();
  new.changed_at := pg_catalog.now();
  return new;
end $$;

-- Security definer: before Postgres 18, deleting an account runs this as Supabase's login service, which has no rights here.
create or replace function public.staff_roles_record() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb;
  new_row jsonb;
begin
  if tg_op <> 'INSERT' then
    old_row := pg_catalog.to_jsonb(old) - 'changed_by' - 'changed_at';
  end if;
  if tg_op <> 'DELETE' then
    new_row := pg_catalog.to_jsonb(new) - 'changed_by' - 'changed_at';
  end if;

  if old_row ->> 'role' = 'approver' and (old_row ->> 'active')::boolean
    and not coalesce(new_row ->> 'role' = 'approver' and (new_row ->> 'active')::boolean, false)
  then
    -- "for update" makes the stricter transaction levels fail here too, instead of trusting an old view of the table.
    perform 1 from public.staff_roles s where s.role = 'approver' and s.active limit 1 for update;
    if not found then
      raise exception 'The last active approver cannot be removed. Add another approver first.';
    end if;
  end if;

  insert into public.role_history (action, user_id, old_state, new_state, changed_by, changed_at)
  values (tg_op, coalesce(new_row ->> 'user_id', old_row ->> 'user_id')::uuid, old_row, new_row, auth.uid(), pg_catalog.now());
  return null;
end $$;

create or replace function public.refuse_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'The rows of % cannot be changed or removed this way.', tg_table_name;
end $$;

create or replace trigger staff_roles_lock before insert or update or delete on public.staff_roles
  for each statement execute function public.staff_roles_lock();
create or replace trigger staff_roles_stamp before insert or update on public.staff_roles
  for each row execute function public.staff_roles_stamp();
create or replace trigger staff_roles_record after insert or update or delete on public.staff_roles
  for each row execute function public.staff_roles_record();
create or replace trigger staff_roles_no_truncate before truncate on public.staff_roles
  for each statement execute function public.refuse_change();
create or replace trigger role_history_append_only before update or delete or truncate on public.role_history
  for each statement execute function public.refuse_change();

-- What the app calls -----------------------------------------------------

create or replace function public.my_roles() returns table (role text, full_name text)
language sql stable security definer set search_path = '' as $$
  select s.role, s.full_name from public.staff_roles s where s.user_id = auth.uid() and s.active
$$;

create or replace function public.list_officers()
returns table (user_id uuid, email text, full_name text, changed_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.staff_roles s where s.user_id = auth.uid() and s.role = 'approver' and s.active) then
    raise exception 'Only an approver can do this.' using errcode = '42501';
  end if;
  return query
    select s.user_id, u.email::text, s.full_name, s.changed_at
    from public.staff_roles s join auth.users u on u.id = s.user_id
    where s.role = 'officer' and s.active
    order by s.full_name, u.email;
end $$;

create or replace function public.set_officer(target_email text, full_name text, active boolean) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  target uuid;
begin
  -- First, with the same answer for every email, so nobody else can learn who has an account.
  if not exists (select 1 from public.staff_roles s where s.user_id = auth.uid() and s.role = 'approver' and s.active) then
    raise exception 'Only an approver can do this.' using errcode = '42501';
  end if;

  if set_officer.active is null then
    raise exception 'Choose whether to add or remove the officer.';
  end if;

  begin
    select u.id into strict target from auth.users u
    where pg_catalog.lower(u.email) = pg_catalog.lower(pg_catalog.btrim(set_officer.target_email));
  exception
    when no_data_found then
      raise exception 'No account uses that email. Create the account in Supabase first.';
    when too_many_rows then
      raise exception 'More than one account uses that email. Ask the project owner to remove the extra one.';
  end;

  if set_officer.active then
    if coalesce(pg_catalog.btrim(set_officer.full_name), '') = '' then
      raise exception 'Enter the full name of the officer.';
    end if;
    if pg_catalog.length(pg_catalog.btrim(set_officer.full_name)) > 100 then
      raise exception 'The full name can have up to 100 letters.';
    end if;
    insert into public.staff_roles (user_id, role, active, full_name)
    values (target, 'officer', true, pg_catalog.btrim(set_officer.full_name))
    on conflict (user_id, role) do update set active = true, full_name = excluded.full_name;
  else
    update public.staff_roles s set active = false where s.user_id = target and s.role = 'officer' and s.active;
    if not found then
      raise exception 'That person is not an officer.';
    end if;
  end if;
end $$;

-- Supabase lets everyone call a new function, so take that back, then open only what the app needs.
revoke all on function
  public.staff_roles_lock(), public.staff_roles_stamp(), public.staff_roles_record(), public.refuse_change(),
  public.my_roles(), public.list_officers(), public.set_officer(text, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.my_roles(), public.list_officers(), public.set_officer(text, text, boolean) to authenticated;
