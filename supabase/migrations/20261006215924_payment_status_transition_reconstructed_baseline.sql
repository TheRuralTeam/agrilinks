-- Reconstructed baseline for the payment status transition guard.
--
-- Recovery provenance:
-- The linked Supabase catalog contains this exact function definition, while
-- the repository migration sequence reaches a later ALTER FUNCTION without
-- creating it. Definition captured with read-only pg_get_functiondef. This is
-- a reconstruction, not the original historical migration.

CREATE OR REPLACE FUNCTION public.payment_status_transition_allowed(
  old_status text,
  new_status text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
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
