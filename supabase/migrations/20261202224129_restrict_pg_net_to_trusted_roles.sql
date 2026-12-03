-- pg_net queues outbound HTTP requests. Application clients must not call it directly.
-- The production extension objects are owned by Supabase's internal supabase_admin role.
-- This migration attempts least-privilege grants; if the migration role is not the
-- extension owner (or a member of it), PostgreSQL will leave those owner-managed ACLs
-- unchanged. Verify the resulting ACLs after extension upgrades.
REVOKE USAGE ON SCHEMA net FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA net TO postgres, service_role, supabase_functions_admin;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA net FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA net TO postgres, service_role, supabase_functions_admin;
