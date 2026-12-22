-- Contract test: accepted marketplace orders cannot be self-purchases.
DO $contract$
DECLARE
  v_definition text;
  v_trigger_count integer;
BEGIN
  v_definition := pg_get_functiondef(
    'public.prevent_supplier_self_order_acceptance()'::regprocedure
  );

  IF position('NEW.status = ''accepted''' IN v_definition) = 0
     OR position('NEW.user_id IS NOT DISTINCT FROM v_supplier_id' IN v_definition) = 0
     OR position('SELLER_CANNOT_ACCEPT_OWN_ORDER' IN v_definition) = 0
     OR position('42501' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'SUPPLIER_MUST_NOT_ACCEPT_OWN_MARKETPLACE_ORDER';
  END IF;

  SELECT count(*)
    INTO v_trigger_count
  FROM pg_trigger
  WHERE tgrelid = 'public.pre_orders'::regclass
    AND tgname = 'trg_prevent_supplier_self_order_acceptance'
    AND NOT tgisinternal;

  IF v_trigger_count <> 1 THEN
    RAISE EXCEPTION 'SELF_ORDER_ACCEPTANCE_GUARD_TRIGGER_MUST_EXIST_ONCE';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.pre_orders AS po
    JOIN public.products AS p ON p.id = po.product_id
    WHERE po.user_id = p.user_id
      AND po.status = 'accepted'
      AND po.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'LEGACY_ACCEPTED_SELF_ORDERS_MUST_BE_RECONCILED';
  END IF;

  RAISE NOTICE 'PASS: supplier self-order acceptance is blocked and legacy invalid records are reconciled';
END;
$contract$;
