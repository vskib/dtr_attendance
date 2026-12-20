# Setting up the accounts

For the project owner. Do this once, in your Supabase project at supabase.com. It takes a few minutes, and no database knowledge is needed. Supabase sometimes renames its menus; if a name here does not match, look for the closest one.

**Never share the secret key (`sb_secret_...` or `service_role`) or the database password.** Not in a chat, an email, a screenshot or this repository. These steps do not need them, and neither does the app.

## 1. Turn off public sign-up

1. In the left menu, open **Authentication**, then **Sign In / Providers**.
2. Turn off **Allow new users to sign up**. Leave **Confirm email** on.
3. Press **Save changes**.

## 2. Run the database file

1. Open [`migrations/0001_roles.sql`](migrations/0001_roles.sql) and copy everything in it.
2. In the left menu, open **SQL Editor** and start a new query.
3. Paste, then press **Run**. If Supabase asks you to confirm, check that you pasted the whole file, then confirm.
4. You should see **Success. No rows returned**.

Running the file again is safe. It keeps your accounts and roles.

## 3. Create the accounts

Do this for the approver and for each officer.

1. Open **Authentication**, then **Users**.
2. Press **Add user**, then **Create new user**.
3. Type the person's email and a strong password that is used nowhere else.
4. Tick **Auto Confirm User**. Without it, the person cannot sign in.
5. Press **Create user**, and give the password to that person privately.

An account alone gives no access. The next steps give the roles.

## 4. Make the first approver

1. Open **SQL Editor** and start a new query.
2. Paste this, and change `Full Name Here` and `captain@example.com` to the approver's real name and email. Keep the quote marks. If the name has an apostrophe, type it twice: `O''Brien`.

```sql
insert into public.staff_roles (user_id, role, full_name) select id, 'approver', 'Full Name Here' from auth.users where lower(email) = lower('captain@example.com') on conflict (user_id, role) do update set active = true, full_name = excluded.full_name returning role, full_name, active;
```

3. Press **Run**. You should see one row with `approver`, the name, and `true`.

If you see **No rows returned**, nobody has that email. Check the spelling against **Authentication > Users**, then run it again.

## 5. Check that it worked

Run this in a new query:

```sql
select u.email, s.role, s.full_name, s.active from public.staff_roles s join auth.users u on u.id = s.user_id order by s.role, u.email;
```

You should see one row: the approver's email, `approver`, the name, and `true`. Officers do not show yet. The approver adds them in the app, on the **Officers** screen, using the emails from step 3. After that they show here too.

## If something goes wrong

| What you see | What to do |
|---|---|
| `relation "public.staff_roles" does not exist` | Step 2 did not finish. Run the whole file again. |
| `syntax error` | Part of the text is missing, or a quote mark was lost. Copy it again and change only the name and email. |
| `permission denied` | Check that the role shown near the **Run** button is `postgres`, then run it again. |
| `The last active approver cannot be removed` | This is a protection. Make another approver with step 4, then remove the old one. |
| `Database error deleting user` on the **Users** page | Usually the same protection: that account is the last active approver. |
| Anything else | Copy the error message and send it to the developer. Do not send keys or passwords. |

To replace an approver, do step 4 for the new one first. Then run this with the old approver's email:

```sql
update public.staff_roles set active = false where role = 'approver' and user_id = (select id from auth.users where lower(email) = lower('old-captain@example.com')) returning role, full_name, active;
```

You should see one row with `false`.

Every role change is kept in the `role_history` table, which you can read under **Table Editor**. An empty `changed_by` means the change was made here in Supabase, not in the app.

## 6. Keep a copy of the records (phase 4)

1. Run [`migrations/0002_sync.sql`](migrations/0002_sync.sql) in the SQL Editor. You should see **Success. No rows returned**.
2. Under **Authentication > Users**, add one more user for the hall device, with **Auto Confirm User** ticked. Use a strong password that no person uses.
3. Run [`queries/make_station.sql`](queries/make_station.sql) with that email. You should see one row.
4. In the app, open **Officer > Backup**, and sign the device in with that email and password once.

## 7. Restore from the server copy

Run [`migrations/0003_restore.sql`](migrations/0003_restore.sql) once. Then on an empty device, sign in as an officer while online, open **Officer > Backup** and press **Check the server copy**.
