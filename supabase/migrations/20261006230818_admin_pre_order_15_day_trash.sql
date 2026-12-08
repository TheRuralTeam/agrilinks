-- Restores the production-recorded 20261006230818 migration.
-- Source of truth: pg_get_functiondef() inspected read-only in project
-- oqcrfqtlfqwrxxmsjpaf on 2026-12-07.
-- The function permanently removes only trashed pre-orders whose retention
-- deadline has passed and which have no payment_intents linked to them.
-- Preserve the exact production implementation and execution boundary.

CREATE OR REPLACE FUNCTION public.purge_expired_pre_order_trash()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_count integer;
BEGIN
  DELETE FROM public.pre_orders p
  WHERE p.deleted_at IS NOT NULL
    AND p.deleted_until <= now()
    AND NOT EXISTS (
      SELECT 1
      FROM public.payment_intents pi
      WHERE pi.pre_order_id = p.id
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_expired_pre_order_trash()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_pre_order_trash()
  TO service_role;
