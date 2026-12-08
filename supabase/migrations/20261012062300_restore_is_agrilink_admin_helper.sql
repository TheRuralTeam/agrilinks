-- Restore the root-administrator predicate used by the Sourcing RLS policies.
-- This helper existed in deployed schema assumptions but was missing from the
-- executable migration history, causing clean replay to fail at the first policy.
CREATE OR REPLACE FUNCTION public.is_agrilink_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    COALESCE(public.is_root_admin(auth.uid()), false)
    OR COALESCE(public.is_super_root(auth.uid()), false);
$$;

REVOKE ALL ON FUNCTION public.is_agrilink_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_agrilink_admin() TO authenticated, service_role;
