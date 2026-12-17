-- Allow authenticated sessions to invoke the narrowly-scoped RLS helper.
-- The private schema remains inaccessible to anon and no table privileges are granted.
grant usage on schema private to authenticated;
grant execute on function private.can_manage_driver_compliance() to authenticated;
