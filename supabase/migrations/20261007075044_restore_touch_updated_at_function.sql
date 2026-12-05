-- Restore the trigger helper that exists in production but was missing
-- from the clean local migration chain. This file intentionally precedes
-- 20261007075045, which revokes client execution on internal trigger helpers.
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.touch_updated_at() TO postgres, service_role;
