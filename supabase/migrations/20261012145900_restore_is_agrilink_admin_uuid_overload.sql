-- Restore the UUID overload used by freight RLS policies.
-- Keep authorization semantics centralized in the existing no-argument helper:
-- callers may only evaluate their own admin status; service_role remains trusted.
CREATE OR REPLACE FUNCTION public.is_agrilink_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.role() = 'service_role'
    OR (
      p_user_id IS NOT NULL
      AND p_user_id = auth.uid()
      AND public.is_agrilink_admin()
    );
$function$;

REVOKE ALL ON FUNCTION public.is_agrilink_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_agrilink_admin(uuid) TO authenticated, service_role;
