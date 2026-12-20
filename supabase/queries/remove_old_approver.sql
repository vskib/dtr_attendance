-- Run only after the new approver exists: the last active approver cannot be removed.
update public.staff_roles set active = false
where role = 'approver' and user_id = (select id from auth.users where lower(email) = lower('old-captain@example.com'))
returning role, full_name, active;
