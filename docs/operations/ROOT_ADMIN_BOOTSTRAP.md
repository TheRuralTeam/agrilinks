# Root administrator bootstrap

This is an environment-specific operational action, not a schema migration.

## Policy

- Never embed a real user's UUID or email in a schema migration.
- Never grant root/admin privileges during clean database replay.
- The target account must already exist in `auth.users` and `public.users`.
- The Auth email must be confirmed and must exactly match the operator-supplied email.
- Execute only from a trusted operator workstation with a privileged database connection.
- Never expose the database connection string, service-role key or bootstrap parameters to the browser/mobile app.
- Record the operator, approval/ticket and execution result in the operational change log.

## Current production check

A read-only catalog/data check confirmed the existing designated root profile currently has:
- `is_root_admin = true`;
- `is_super_root = true`;
- an `admin` row in `public.user_roles`;
- rows in `public.admin_permissions`.

No account activation or privilege change was performed during this audit.

## Controlled invocation

The parameterized script is `supabase/scripts/bootstrap-root-admin.psql`. It validates that:
1. the supplied UUID resolves to an Auth user;
2. the Auth email matches the supplied email;
3. the Auth email is confirmed;
4. the corresponding application profile exists.

It then applies the root flags, admin role and the approved administrative permission set in one transaction, and writes a `ROOT_ADMIN_BOOTSTRAPPED` audit event. Any failed validation aborts the transaction.

Example invocation from a trusted shell:

```bash
psql "$SUPABASE_DB_URL" \
  -v admin_user_id="$VERIFIED_ADMIN_USER_ID" \
  -v admin_email="$VERIFIED_ADMIN_EMAIL" \
  -v ON_ERROR_STOP=1 \
  -f supabase/scripts/bootstrap-root-admin.psql
```

Do not run this script as part of CI, migration replay, Vercel build or client application flow. Review the target identity and approval before execution. The script has not been run against production as part of this audit.
