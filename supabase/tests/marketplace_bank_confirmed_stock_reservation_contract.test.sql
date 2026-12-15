-- Contract checks for the bank-confirmed marketplace stock reservation lifecycle.
DO $contract$
DECLARE
  v_pre_order_trigger text;
  v_pre_order_trigger_count integer;
  v_payment_confirmation text;
  v_allocation_function text;
  v_consume text;
  v_release text;
  v_guard text;
  v_admin_accept text;
  v_admin_freight_accept text;
  v_supplier_accept text;
BEGIN
  v_pre_order_trigger := pg_get_functiondef(
    'public.validate_pre_order_delivery_coordinates()'::regprocedure
  );
  IF position('NEW.stock_reserved := false' IN v_pre_order_trigger) = 0
     OR position('update public.products' IN lower(v_pre_order_trigger)) > 0
     OR position('reserved_quantity' IN v_pre_order_trigger) > 0
     OR position('NEW.reservation_expires_at := NULL' IN v_pre_order_trigger) = 0 THEN
    RAISE EXCEPTION 'PRE_ORDER_CREATION_MUST_NOT_RESERVE_STOCK';
  END IF;

  SELECT count(*) INTO v_pre_order_trigger_count
  FROM pg_trigger
  WHERE tgrelid = 'public.pre_orders'::regclass
    AND tgfoid = 'public.validate_pre_order_delivery_coordinates()'::regprocedure
    AND NOT tgisinternal;

  IF v_pre_order_trigger_count <> 1 THEN
    RAISE EXCEPTION 'PRE_ORDER_VALIDATION_TRIGGER_COUNT_MUST_BE_ONE: %', v_pre_order_trigger_count;
  END IF;

  v_payment_confirmation := pg_get_functiondef(
    'public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamp with time zone,text,text)'::regprocedure
  );
  IF position('authorized_payment_reconciliations' IN v_payment_confirmation) = 0
     OR position('FOR UPDATE' IN upper(v_payment_confirmation)) = 0
     OR position('BANK_CREDIT_CONFIRMED_STOCK_RECONCILIATION_REQUIRED' IN v_payment_confirmation) = 0
     OR position('BANK_CREDIT_CONFIRMED_INSUFFICIENT_STOCK' IN v_payment_confirmation) = 0
     OR position('SET quantity = quantity - v_order.quantity' IN v_payment_confirmation) = 0
     OR position('reserved_quantity = reserved_quantity + v_order.quantity' IN v_payment_confirmation) = 0
     OR position('SET status = ''succeeded''' IN v_payment_confirmation) = 0 THEN
    RAISE EXCEPTION 'BANK_CONFIRMATION_MUST_RECONCILE_AND_RESERVE_ATOMICALLY';
  END IF;

  v_guard := pg_get_functiondef(
    'public.guard_pre_order_cancellation_during_delivery()'::regprocedure
  );
  IF position('public.assert_payment_admin()' IN v_guard) = 0
     OR position('authorized_payment_reconciliations' IN v_guard) = 0
     OR position('BANK_RECONCILIATION_REQUIRED_FOR_STOCK_RESERVATION' IN v_guard) = 0
     OR position('NEW.stock_reserved := false' IN v_guard) > 0 THEN
    RAISE EXCEPTION 'STOCK_TRANSITION_MUST_REQUIRE_BANK_RECONCILIATION_AND_MUST_NOT_SUPPRESS_RELEASE_TRIGGER';
  END IF;

  v_admin_accept := pg_get_functiondef(
    'public.admin_update_pre_order_status(uuid,text)'::regprocedure
  );
  IF position('reserved_quantity' IN v_admin_accept) > 0
     OR position('stock_reserved=CASE' IN v_admin_accept) > 0
     OR position('stock_reserved = CASE' IN v_admin_accept) > 0 THEN
    RAISE EXCEPTION 'ADMIN_COMMERCIAL_ACCEPTANCE_MUST_NOT_RESERVE_STOCK';
  END IF;

  v_admin_freight_accept := pg_get_functiondef(
    'public.admin_accept_pre_order_with_freight(uuid,numeric)'::regprocedure
  );
  IF position('reserved_quantity' IN v_admin_freight_accept) > 0
     OR position('stock_reserved = true' IN lower(v_admin_freight_accept)) > 0
     OR position('interval ''5 minutes''' IN lower(v_admin_freight_accept)) > 0
     OR position('reservation_expires_at = null' IN lower(v_admin_freight_accept)) = 0 THEN
    RAISE EXCEPTION 'ADMIN_FREIGHT_ACCEPTANCE_MUST_NOT_RESERVE_OR_EXPIRE_STOCK';
  END IF;

  v_supplier_accept := pg_get_functiondef(
    'public.respond_to_pre_order(uuid,text)'::regprocedure
  );
  IF position('reserved_quantity' IN v_supplier_accept) > 0
     OR position('stock_reserved=CASE' IN v_supplier_accept) > 0
     OR position('stock_reserved = CASE' IN v_supplier_accept) > 0 THEN
    RAISE EXCEPTION 'SUPPLIER_COMMERCIAL_ACCEPTANCE_MUST_NOT_RESERVE_STOCK';
  END IF;

  SELECT pg_get_functiondef('public.create_marketplace_payment_allocations()'::regprocedure)
  INTO v_allocation_function;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.payment_intents'::regclass
      AND tgfoid = 'public.create_marketplace_payment_allocations()'::regprocedure
      AND NOT tgisinternal
  ) OR position('''seller''' IN v_allocation_function) = 0
     OR position('''driver''' IN v_allocation_function) = 0
     OR position('''platform_fee''' IN v_allocation_function) = 0
     OR position('''blocked''' IN v_allocation_function) = 0 THEN
    RAISE EXCEPTION 'BANK_CONFIRMED_PAYMENT_MUST_CREATE_THREE_BLOCKED_ALLOCATIONS';
  END IF;

  v_consume := pg_get_functiondef('public.consume_marketplace_reservation()'::regprocedure);
  IF position('NEW.status = ''completed''' IN v_consume) = 0
     OR position('NEW.stock_reserved := false' IN v_consume) = 0
     OR position('reserved_quantity' IN v_consume) = 0 THEN
    RAISE EXCEPTION 'DELIVERED_ORDER_MUST_CONSUME_RESERVED_QUANTITY';
  END IF;

  v_release := pg_get_functiondef('public.release_marketplace_reservation(uuid,boolean)'::regprocedure);
  IF position('IF NOT FOUND OR NOT v_order.stock_reserved' IN v_release) = 0
     OR position('reserved_quantity' IN v_release) = 0
     OR position('status = ''active''' IN lower(v_release)) > 0 THEN
    RAISE EXCEPTION 'RESERVATION_RELEASE_MUST_BE_IDEMPOTENT_AND_MUST_NOT_REACTIVATE_REMOVED_PRODUCTS';
  END IF;

  RAISE NOTICE 'PASS: commercial acceptance does not reserve stock; independent bank confirmation reserves atomically; completion consumes and cancellation releases only a real reservation';
END;
$contract$;
