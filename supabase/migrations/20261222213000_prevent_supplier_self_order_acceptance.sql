BEGIN;

-- A marketplace pre-order must always represent two different parties.
-- Creation already checks this; this trigger closes the legacy acceptance paths
-- (supplier RPC, admin RPC, and direct authenticated status updates).
CREATE OR REPLACE FUNCTION public.prevent_supplier_self_order_acceptance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_supplier_id uuid;
BEGIN
  IF NEW.status = 'accepted'
     AND OLD.status IS DISTINCT FROM NEW.status THEN
    SELECT p.user_id
      INTO v_supplier_id
    FROM public.products AS p
    WHERE p.id = NEW.product_id;

    IF v_supplier_id IS NOT NULL
       AND NEW.user_id IS NOT DISTINCT FROM v_supplier_id THEN
      RAISE EXCEPTION 'SELLER_CANNOT_ACCEPT_OWN_ORDER'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.prevent_supplier_self_order_acceptance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prevent_supplier_self_order_acceptance ON public.pre_orders;
CREATE TRIGGER trg_prevent_supplier_self_order_acceptance
  BEFORE UPDATE OF status ON public.pre_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_supplier_self_order_acceptance();

-- Reconcile only invalid legacy self-orders that are unpaid, unreserved,
-- have no payment intent/order, and never produced a freight load.
-- Keep the historical row; do not create a false driver opportunity.
WITH repaired AS (
  UPDATE public.pre_orders AS po
  SET status = 'rejected',
      updated_at = pg_catalog.now()
  FROM public.products AS p
  WHERE p.id = po.product_id
    AND po.user_id = p.user_id
    AND po.status = 'accepted'
    AND po.payment_status = 'unpaid'
    AND po.stock_reserved IS FALSE
    AND po.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.payment_intents AS pi
      WHERE pi.pre_order_id = po.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.orders AS o
      WHERE o.pre_order_id = po.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.freight_loads AS fl
      WHERE fl.pre_order_id = po.id
    )
  RETURNING po.id, po.user_id, po.product_id
)
INSERT INTO public.audit_logs (
  user_id,
  action,
  log_time,
  event_type,
  user_type,
  details
)
SELECT
  repaired.user_id,
  'SYSTEM_RECONCILED_INVALID_SELF_ORDER',
  pg_catalog.now(),
  'PRE_ORDER_STATUS_CHANGED',
  'system',
  pg_catalog.jsonb_build_object(
    'pre_order_id', repaired.id,
    'product_id', repaired.product_id,
    'previous_status', 'accepted',
    'new_status', 'rejected',
    'reason', 'buyer_and_supplier_are_the_same_account',
    'payment_status', 'unpaid',
    'freight_load_created', false
  )
FROM repaired;

COMMIT;
