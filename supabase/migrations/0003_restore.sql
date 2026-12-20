-- Lets a signed-in officer or approver read the server copy back, to restore a device.
-- Run after 0002_sync.sql. Safe to run again: it keeps the data. Station accounts cannot read.

-- the order the records arrived in, so the newest version of a person or card can be told apart
alter table public.records add column if not exists n bigint generated always as identity;
create unique index if not exists records_n on public.records (n);

create or replace function public.download_records(after bigint, max_rows integer default 500)
returns table (n bigint, kind text, body jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.staff_roles s where s.user_id = auth.uid() and s.active) then
    raise exception 'Only an officer or approver can read the server copy.' using errcode = '42501';
  end if;
  return query
    select r.n, r.kind, r.body from public.records r
    where r.n > download_records.after
    order by r.n
    limit least(greatest(download_records.max_rows, 1), 500);
end $$;

revoke all on function public.download_records(bigint, integer) from public, anon, authenticated, service_role;
grant execute on function public.download_records(bigint, integer) to authenticated;
