-- Who has which role.
select u.email, s.role, s.full_name, s.active
from public.staff_roles s join auth.users u on u.id = s.user_id
order by s.role, u.email;
