-- Shared trigger/state-machine helpers were present in production but had
-- no tracked creation migration in the web repository.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_updated_at() TO service_role;

CREATE OR REPLACE FUNCTION public.payment_status_transition_allowed(
  old_status text,
  new_status text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT CASE old_status
    WHEN 'created' THEN new_status IN ('pending','processing','cancelled','expired','failed')
    WHEN 'pending' THEN new_status IN ('processing','succeeded','failed','cancelled','expired')
    WHEN 'processing' THEN new_status IN ('succeeded','failed','cancelled','expired')
    WHEN 'succeeded' THEN new_status IN ('refunded')
    WHEN 'failed' THEN new_status IN ('pending','processing')
    WHEN 'cancelled' THEN false
    WHEN 'expired' THEN false
    WHEN 'refunded' THEN false
    ELSE false
  END;
$function$;

REVOKE ALL ON FUNCTION public.payment_status_transition_allowed(text,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payment_status_transition_allowed(text,text)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.set_updated_at() IS
  'Sets updated_at on row changes; trigger-only execution.';
COMMENT ON FUNCTION public.payment_status_transition_allowed(text,text) IS
  'Pure transition allow-list for payment intent states.';
