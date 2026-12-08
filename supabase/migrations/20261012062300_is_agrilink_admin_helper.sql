-- Reconstruct the admin predicate used by the sourcing RLS policies.
-- Provenance: read-only pg_get_functiondef(), pg_proc and ACL inspection
-- of AgriLink production project oqcrfqtlfqwrxxmsjpaf on 2026-12-08.
-- The helper existed in production but was absent from the tracked clean chain.
-- Keep this definition and its execution semantics aligned with the catalog:
-- SQL/STABLE, invoker security, empty search_path, and existing JWT checks.
CREATE OR REPLACE FUNCTION public.is_agrilink_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT coalesce(auth.jwt() #>> '{app_metadata,role}' = 'admin', false)
    OR coalesce(auth.jwt() #>> '{app_metadata,is_admin}' = 'true', false)
    OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'suporteagrilink@gmail.com';
$function$;

-- PostgreSQL grants EXECUTE to PUBLIC on newly-created functions by default.
-- Preserve the additional role grants observed in production.
GRANT EXECUTE ON FUNCTION public.is_agrilink_admin() TO anon, authenticated, service_role;
