-- Run once, after migrations/0001_roles.sql and after adding the user under Authentication.
-- Change the name and email here in the SQL Editor only. Do not save real ones in this file: the repository is public.
-- Returns one row. No row means no account has that email.
insert into public.staff_roles (user_id, role, full_name)
select id, 'approver', 'Full Name Here' from auth.users
where lower(email) = lower('captain@example.com')
on conflict (user_id, role) do update set active = true, full_name = excluded.full_name
returning role, full_name, active;
