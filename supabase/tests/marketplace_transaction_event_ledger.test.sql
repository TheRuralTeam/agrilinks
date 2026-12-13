BEGIN;

DO $ledger_contract$
DECLARE
  v_definition text;
  v_config text[];
  v_function regprocedure;
BEGIN
  -- Business records may be archived/deactivated, but their event ledger must
  -- never disappear through ON DELETE CASCADE.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.order_transaction_events'::regclass
      AND conname = 'order_transaction_events_pre_order_id_restrict_fkey'
      AND contype = 'f' AND confdeltype = 'r'
      AND confrelid = 'public.pre_orders'::regclass
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.order_transaction_events'::regclass
      AND conname = 'order_transaction_events_order_id_restrict_fkey'
      AND contype = 'f' AND confdeltype = 'r'
      AND confrelid = 'public.orders'::regclass
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.order_transaction_events'::regclass
      AND conname = 'order_transaction_events_freight_load_id_restrict_fkey'
      AND contype = 'f' AND confdeltype = 'r'
      AND confrelid = 'public.freight_loads'::regclass
  ) THEN
    RAISE EXCEPTION 'MARKETPLACE_EVENT_LEDGER_FOREIGN_KEYS_MUST_RESTRICT_DELETE';
  END IF;

  -- Guard against regressions to mutually exclusive ELSIF branches.
  v_function := 'public.log_pre_order_transaction_event()'::regprocedure;
  v_definition := lower(pg_get_functiondef(v_function));
  IF position('if new.status is distinct from old.status then' IN v_definition) = 0
    OR position('if new.payment_status is distinct from old.payment_status then' IN v_definition) = 0
    OR position('elsif new.payment_status' IN v_definition) > 0 THEN
    RAISE EXCEPTION 'PRE_ORDER_STATUS_AND_PAYMENT_EVENTS_MUST_BE_INDEPENDENT';
  END IF;

  v_function := 'public.log_order_transaction_event()'::regprocedure;
  v_definition := lower(pg_get_functiondef(v_function));
  IF position('if new.status is distinct from old.status then' IN v_definition) = 0
    OR position('if new.payment_status is distinct from old.payment_status then' IN v_definition) = 0
    OR position('elsif new.payment_status' IN v_definition) > 0 THEN
    RAISE EXCEPTION 'ORDER_STATUS_AND_PAYMENT_EVENTS_MUST_BE_INDEPENDENT';
  END IF;

  v_function := 'public.log_freight_transaction_event()'::regprocedure;
  v_definition := lower(pg_get_functiondef(v_function));
  IF position('if new.status is distinct from old.status then' IN v_definition) = 0
    OR position('if new.driver_id is distinct from old.driver_id then' IN v_definition) = 0
    OR position('if new.vehicle_id is distinct from old.vehicle_id then' IN v_definition) = 0
    OR position('driver_assignment_changed' IN v_definition) = 0
    OR position('freight_vehicle_assignment_changed' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'FREIGHT_STATUS_AND_ASSIGNMENT_EVENTS_MUST_BE_INDEPENDENT';
  END IF;

  -- SECURITY DEFINER trigger functions must not inherit a mutable search_path.
  FOREACH v_function IN ARRAY ARRAY[
    'public.record_order_transaction_event(text,uuid,uuid,uuid,text,text,uuid,jsonb)'::regprocedure,
    'public.log_pre_order_transaction_event()'::regprocedure,
    'public.log_order_transaction_event()'::regprocedure,
    'public.log_freight_transaction_event()'::regprocedure
  ]
  LOOP
    SELECT p.proconfig INTO v_config FROM pg_proc p WHERE p.oid = v_function;
    IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_function)
      OR NOT (coalesce(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
      RAISE EXCEPTION 'MARKETPLACE_LEDGER_FUNCTION_SECURITY_INVALID:%', v_function;
    END IF;
  END LOOP;

  IF has_function_privilege('anon', 'public.record_order_transaction_event(text,uuid,uuid,uuid,text,text,uuid,jsonb)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.record_order_transaction_event(text,uuid,uuid,uuid,text,text,uuid,jsonb)', 'EXECUTE')
    OR has_function_privilege('service_role', 'public.record_order_transaction_event(text,uuid,uuid,uuid,text,text,uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'MARKETPLACE_EVENT_INSERT_HELPER_MUST_NOT_BE_CLIENT_EXECUTABLE';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.pre_orders'::regclass
      AND tgname = 'trg_log_pre_order_transaction_event' AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.orders'::regclass
      AND tgname = 'trg_log_order_transaction_event' AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.freight_loads'::regclass
      AND tgname = 'trg_log_freight_transaction_event' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'MARKETPLACE_EVENT_LEDGER_TRIGGER_MISSING';
  END IF;
END;
$ledger_contract$;

ROLLBACK;
