-- The server copy of the records. Run after 0001_roles.sql. Safe to run again: it keeps the data.
-- The app never touches the tables. It calls upload_records(), which checks the caller and only ever adds.

-- Which accounts are hall devices. Filled with queries/make_station.sql.
create table if not exists public.stations (
  user_id uuid primary key references auth.users (id) on delete cascade,
  label text not null default 'Station',
  added_at timestamptz not null default now()
);

create table if not exists public.records (
  id text primary key check (length(id) between 1 and 200),
  kind text not null check (kind in ('people', 'cards', 'log', 'audit', 'schedules', 'dutyChanges', 'notes',
    'specialDays', 'corrections', 'decisions', 'dtrApprovals', 'flags')),
  device_id text,
  seq bigint,
  body jsonb not null,
  received_by uuid,
  received_at timestamptz not null default now()
);
create unique index if not exists records_log_position on public.records (device_id, seq) where kind = 'log';
create index if not exists records_log_seq on public.records (seq) where kind = 'log';

alter table public.stations enable row level security;
alter table public.records enable row level security;
revoke all on public.stations, public.records from public, anon, authenticated, service_role;

-- A log entry must hash to what it says, and must follow an entry the server already has.
create or replace function public.records_check_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b jsonb := new.body;
  field text;
  computed text;
  position bigint;
begin
  if new.kind <> 'log' then
    return new;
  end if;
  -- the same record sent again is dropped by "on conflict do nothing", so it needs no second check
  if exists (select 1 from public.records r where r.id = new.id and r.body = new.body) then
    return new;
  end if;
  foreach field in array array['v', 'seq', 'id', 'personId', 'type', 'slot', 'atUtc', 'localDate', 'deviceId', 'prevHash', 'hash'] loop
    if b ->> field is null then
      raise exception 'A log entry is missing %.', field;
    end if;
  end loop;
  if new.id <> 'log:' || (b ->> 'id') then
    raise exception 'A log entry has the wrong ID.';
  end if;

  computed := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.concat_ws(E'\n',
    b ->> 'v', b ->> 'seq', b ->> 'id', b ->> 'personId', b ->> 'type', b ->> 'slot', b ->> 'atUtc',
    b ->> 'localDate', b ->> 'deviceId', coalesce(b ->> 'replaces', ''), b ->> 'prevHash'), 'UTF8')), 'hex');
  if computed <> b ->> 'hash' then
    raise exception 'Log entry % does not match its hash.', b ->> 'seq';
  end if;

  position := (b ->> 'seq')::bigint;
  if position = 1 then
    if b ->> 'prevHash' <> pg_catalog.repeat('0', 64) then
      raise exception 'The first log entry has the wrong start.';
    end if;
  elsif not exists (select 1 from public.records r where r.kind = 'log' and r.seq = position - 1 and r.body ->> 'hash' = b ->> 'prevHash') then
    raise exception 'Log entry % does not follow the entry before it.', position;
  end if;

  new.device_id := b ->> 'deviceId';
  new.seq := position;
  return new;
end $$;

create or replace function public.records_refuse_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Records can only be added.';
end $$;

create or replace trigger records_check_log before insert on public.records
  for each row execute function public.records_check_log();
create or replace trigger records_append_only before update or delete or truncate on public.records
  for each statement execute function public.records_refuse_change();

-- Adds the records that are new. All or none.
create or replace function public.upload_records(batch jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  added integer := 0;
  n integer;
begin
  if not exists (select 1 from public.stations s where s.user_id = auth.uid())
    and not exists (select 1 from public.staff_roles s where s.user_id = auth.uid() and s.active) then
    raise exception 'This account may not upload records.' using errcode = '42501';
  end if;
  if pg_catalog.jsonb_array_length(batch) > 500 then
    raise exception 'Too many records at once.';
  end if;
  -- one upload at a time, so two cannot both extend the chain from the same entry
  perform pg_catalog.pg_advisory_xact_lock(7301002);
  for item in select value from pg_catalog.jsonb_array_elements(batch) loop
    insert into public.records (id, kind, body, received_by)
    values (item ->> 'id', item ->> 'kind', item -> 'body', auth.uid())
    on conflict (id) do nothing;
    get diagnostics n = row_count;
    added := added + n;
  end loop;
  return added;
end $$;

revoke all on function public.records_check_log(), public.records_refuse_change(), public.upload_records(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.upload_records(jsonb) to authenticated;
