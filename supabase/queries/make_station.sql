-- Run after 0002_sync.sql, and after adding the hall device's own user under Authentication.
-- Change the email in the SQL Editor only. Returns one row; no row means no account has that email.
insert into public.stations (user_id, label)
select id, 'Hall station' from auth.users where lower(email) = lower('station@example.com')
on conflict (user_id) do update set label = excluded.label
returning label, added_at;
