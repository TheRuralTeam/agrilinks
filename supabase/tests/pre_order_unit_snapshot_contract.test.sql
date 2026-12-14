BEGIN;

DO $test$
DECLARE
  v_definition text;
  v_function regprocedure := 'public.create_marketplace_pre_order(uuid,numeric,text,double precision,double precision,uuid)'::regprocedure;
  v_config text[];
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'pre_orders'
      AND column_name = 'product_unit_snapshot'
      AND data_type = 'text'
  ) THEN
    RAISE EXCEPTION 'pre_orders.product_unit_snapshot is missing or has the wrong type';
  END IF;

  v_definition := pg_get_functiondef(v_function);
  IF position('product_unit_snapshot' IN v_definition) = 0
    OR position('v_product.sale_unit' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'pre-order RPC does not persist the product unit snapshot';
  END IF;

  SELECT p.proconfig INTO v_config
  FROM pg_proc p
  WHERE p.oid = v_function;

  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = v_function)
    OR NOT (coalesce(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'pre-order SECURITY DEFINER RPC must use an empty search_path';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'public.pre_orders'::regclass
      AND tgname = 'trg_pre_orders_unit_snapshot_immutable'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'pre-order unit snapshot immutability trigger is missing';
  END IF;

  IF position('15 minutes' IN v_definition) > 0
    OR position('v_reservation_expires' IN v_definition) > 0 THEN
    RAISE EXCEPTION 'pre-order RPC must not introduce a timed reservation expiry';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = 'public.pre_orders'::regclass
      AND t.tgname = 'trg_pre_order_no_expiration'
      AND NOT t.tgisinternal
      AND position('NEW.reservation_expires_at := NULL' IN pg_get_functiondef(p.oid)) > 0
  ) THEN
    RAISE EXCEPTION 'historical no-expiration contract must remain enforced on insert';
  END IF;

  IF has_function_privilege('anon', v_function, 'EXECUTE')
    OR NOT has_function_privilege('authenticated', v_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'pre-order RPC grants are not restricted to authenticated users';
  END IF;

  IF has_function_privilege('anon', 'public.prevent_pre_order_unit_snapshot_mutation()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.prevent_pre_order_unit_snapshot_mutation()', 'EXECUTE') THEN
    RAISE EXCEPTION 'snapshot trigger function must not be directly executable by client roles';
  END IF;
END;
$test$;

ROLLBACK;
