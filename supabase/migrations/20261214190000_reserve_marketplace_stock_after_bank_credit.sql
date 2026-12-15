-- Reserve marketplace stock only after independent bank-credit confirmation.
-- Existing historical reservations are not rewritten by this migration.
BEGIN;

CREATE OR REPLACE FUNCTION public.validate_pre_order_delivery_coordinates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_product public.products%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NEW.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF NEW.status IS NULL OR NEW.status NOT IN ('pending','aguardando') THEN
    RAISE EXCEPTION 'INVALID_PRE_ORDER_STATUS' USING ERRCODE='22023';
  END IF;
  IF NEW.location IS NULL OR length(btrim(NEW.location)) < 3 THEN
    RAISE EXCEPTION 'DELIVERY_LOCATION_REQUIRED' USING ERRCODE='22023';
  END IF;
  IF (NEW.destination_lat IS NULL) <> (NEW.destination_lng IS NULL) THEN
    RAISE EXCEPTION 'DELIVERY_COORDINATES_PAIR_REQUIRED' USING ERRCODE='22023';
  END IF;
  IF NEW.destination_lat IS NOT NULL AND (
    NEW.destination_lat NOT BETWEEN -90 AND 90 OR
    NEW.destination_lng NOT BETWEEN -180 AND 180
  ) THEN
    RAISE EXCEPTION 'DELIVERY_COORDINATES_INVALID' USING ERRCODE='22023';
  END IF;
  IF NEW.quantity IS NULL OR NEW.quantity <= 0 OR NEW.quantity <> trunc(NEW.quantity) THEN
    RAISE EXCEPTION 'INVALID_QUANTITY' USING ERRCODE='22023';
  END IF;

  SELECT p.* INTO v_product
  FROM public.products AS p
  WHERE p.id = NEW.product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE='P0002';
  END IF;
  IF v_product.status <> 'active' THEN
    RAISE EXCEPTION 'PRODUCT_NOT_AVAILABLE' USING ERRCODE='22023';
  END IF;
  IF v_product.user_id = NEW.user_id THEN
    RAISE EXCEPTION 'SELLER_CANNOT_BUY_OWN_PRODUCT' USING ERRCODE='42501';
  END IF;
  IF v_product.location_lat IS NULL OR v_product.location_lng IS NULL THEN
    RAISE EXCEPTION 'PRODUCT_ORIGIN_COORDINATES_REQUIRED' USING ERRCODE='22023';
  END IF;
  IF COALESCE(v_product.quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'STOCK_UNAVAILABLE:0' USING ERRCODE='22023';
  END IF;
  IF NEW.quantity > COALESCE(v_product.quantity, 0) THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK:%', COALESCE(v_product.quantity, 0)
      USING ERRCODE='22023';
  END IF;

  -- A pre-order is an intent, not a stock reservation.
  NEW.stock_reserved := false;
  NEW.stock_fully_requested := false;
  NEW.reservation_expires_at := NULL;
  RETURN NEW;
END;
$function$;

-- The function alone does not enforce the pre-order contract: attach it to the
-- INSERT path explicitly. Keep this INSERT-only because administrative and
-- payment lifecycle updates are performed under a different actor identity.
-- Production already has the legacy trigger name; remove it to avoid running
-- the same validator twice after this forward migration is applied.
DROP TRIGGER IF EXISTS require_pre_order_delivery_coordinates ON public.pre_orders;
DROP TRIGGER IF EXISTS trg_validate_pre_order_delivery_coordinates ON public.pre_orders;
CREATE TRIGGER trg_validate_pre_order_delivery_coordinates
BEFORE INSERT ON public.pre_orders
FOR EACH ROW
EXECUTE FUNCTION public.validate_pre_order_delivery_coordinates();

CREATE OR REPLACE FUNCTION public.consume_marketplace_reservation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- Acceptance can happen before payment; keep the paid reservation intact
  -- until the order is completed. Completion consumes the reserved quantity.
  IF NEW.status = 'completed'
     AND OLD.status IS DISTINCT FROM 'completed'
     AND NEW.stock_reserved THEN
    UPDATE public.products
    SET reserved_quantity = COALESCE(reserved_quantity, 0) - NEW.quantity,
        updated_at = now()
    WHERE id = NEW.product_id
      AND COALESCE(reserved_quantity, 0) >= NEW.quantity;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'STOCK_RESERVATION_COMMIT_FAILED' USING ERRCODE='23514';
    END IF;

    NEW.stock_reserved := false;
    NEW.reservation_expires_at := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.release_marketplace_reservation(
  p_order_id uuid,
  p_expired boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.pre_orders%ROWTYPE;
BEGIN
  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND OR NOT v_order.stock_reserved THEN
    RETURN;
  END IF;

  UPDATE public.products
  SET quantity = quantity + v_order.quantity,
      reserved_quantity = COALESCE(reserved_quantity, 0) - v_order.quantity,
      updated_at = now()
  WHERE id = v_order.product_id
    AND COALESCE(reserved_quantity, 0) >= v_order.quantity;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_RESERVATION_RELEASE_FAILED' USING ERRCODE='23514';
  END IF;

  UPDATE public.pre_orders
  SET stock_reserved = false,
      reservation_expires_at = NULL,
      status = CASE WHEN p_expired THEN 'expired' ELSE status END,
      updated_at = now()
  WHERE id = p_order_id
    AND stock_reserved = true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_confirm_authorized_recipient_payment(
  p_intent_id uuid,
  p_bank_credit_reference text,
  p_credited_amount numeric,
  p_currency text,
  p_recipient_id uuid,
  p_credited_at timestamptz,
  p_evidence_reference text,
  p_reviewer_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_intent public.payment_intents%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_snapshot jsonb;
  v_reconciliation_id uuid;
  v_existing public.authorized_payment_reconciliations%ROWTYPE;
  v_reserved_total numeric;
BEGIN
  PERFORM public.assert_payment_admin();

  IF p_intent_id IS NULL
     OR NULLIF(btrim(p_bank_credit_reference), '') IS NULL
     OR length(btrim(p_bank_credit_reference)) > 255
     OR p_credited_amount IS NULL
     OR NULLIF(upper(btrim(p_currency)), '') IS NULL
     OR p_recipient_id IS NULL
     OR p_credited_at IS NULL
     OR p_credited_at > now()
     OR NULLIF(btrim(p_evidence_reference), '') IS NULL
     OR length(btrim(p_evidence_reference)) > 500 THEN
    RAISE EXCEPTION 'STRUCTURED_BANK_CREDIT_EVIDENCE_REQUIRED' USING ERRCODE='22023';
  END IF;

  SELECT pi.* INTO v_intent
  FROM public.payment_intents AS pi
  WHERE pi.id = p_intent_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_NOT_FOUND' USING ERRCODE='P0002';
  END IF;

  IF v_intent.provider_id <> 'agrilink_authorized_recipient'
     OR v_intent.purpose <> 'order_payment'
     OR v_intent.status <> 'processing'
     OR v_intent.provider_reference IS NULL
     OR v_intent.financial_snapshot IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_NOT_READY_FOR_RECONCILIATION' USING ERRCODE='22023';
  END IF;
  IF auth.uid() = v_intent.user_id THEN
    RAISE EXCEPTION 'PAYER_CANNOT_RECONCILE_OWN_PAYMENT' USING ERRCODE='42501';
  END IF;

  v_snapshot := v_intent.financial_snapshot;
  IF round(p_credited_amount, 2) <> round(v_intent.amount, 2)
     OR upper(btrim(p_currency)) <> v_intent.currency::text
     OR p_recipient_id::text IS DISTINCT FROM v_snapshot->>'recipient_id' THEN
    RAISE EXCEPTION 'BANK_CREDIT_DOES_NOT_MATCH_PAYMENT_SNAPSHOT' USING ERRCODE='23514';
  END IF;

  SELECT apr.* INTO v_existing
  FROM public.authorized_payment_reconciliations AS apr
  WHERE apr.payment_intent_id = p_intent_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.bank_credit_reference IS DISTINCT FROM btrim(p_bank_credit_reference)
       OR v_existing.credited_amount IS DISTINCT FROM round(p_credited_amount, 2)
       OR v_existing.currency IS DISTINCT FROM upper(btrim(p_currency))
       OR v_existing.recipient_id IS DISTINCT FROM p_recipient_id
       OR v_existing.evidence_reference IS DISTINCT FROM btrim(p_evidence_reference) THEN
      RAISE EXCEPTION 'PAYMENT_ALREADY_RECONCILED' USING ERRCODE='23505';
    END IF;
    v_reconciliation_id := v_existing.id;
  ELSE
    INSERT INTO public.authorized_payment_reconciliations (
      payment_intent_id, buyer_id, reviewer_id, buyer_transfer_reference,
      bank_credit_reference, credited_amount, currency, recipient_id,
      credited_at, evidence_reference, reviewer_note
    )
    VALUES (
      v_intent.id, v_intent.user_id, auth.uid(), v_intent.provider_reference,
      btrim(p_bank_credit_reference), round(p_credited_amount, 2),
      upper(btrim(p_currency)), p_recipient_id, p_credited_at,
      btrim(p_evidence_reference),
      NULLIF(left(btrim(COALESCE(p_reviewer_note, '')), 1000), '')
    )
    RETURNING id INTO v_reconciliation_id;
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_intent.pre_order_id
    AND po.user_id = v_intent.user_id
  FOR UPDATE;

  IF NOT FOUND OR v_order.status <> 'accepted'
     OR COALESCE(v_order.payment_status, 'unpaid') <> 'unpaid' THEN
    RAISE EXCEPTION 'ORDER_NOT_PAYABLE' USING ERRCODE='23514';
  END IF;

  IF v_order.stock_reserved THEN
    SELECT p.* INTO v_product
    FROM public.products AS p
    WHERE p.id = v_order.product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      UPDATE public.payment_intents
      SET failure_code = 'BANK_CREDIT_CONFIRMED_STOCK_RECONCILIATION_REQUIRED',
          updated_at = now()
      WHERE id = v_intent.id;
      INSERT INTO public.audit_logs(user_id, action, event_type, details)
      VALUES (auth.uid(), 'payment.stock_reservation_blocked',
        'BANK_CREDIT_CONFIRMED_STOCK_RECONCILIATION_REQUIRED',
        jsonb_build_object('payment_intent_id', v_intent.id,
          'pre_order_id', v_order.id, 'product_id', v_order.product_id,
          'reconciliation_id', v_reconciliation_id, 'reason', 'PRODUCT_NOT_FOUND'));
      RETURN false;
    END IF;

    SELECT COALESCE(sum(po.quantity), 0) INTO v_reserved_total
    FROM public.pre_orders AS po
    WHERE po.product_id = v_product.id AND po.stock_reserved = true;

    IF COALESCE(v_product.reserved_quantity, 0) <> v_reserved_total THEN
      UPDATE public.payment_intents
      SET failure_code = 'BANK_CREDIT_CONFIRMED_STOCK_RECONCILIATION_REQUIRED',
          updated_at = now()
      WHERE id = v_intent.id;
      INSERT INTO public.audit_logs(user_id, action, event_type, details)
      VALUES (auth.uid(), 'payment.stock_reservation_blocked',
        'BANK_CREDIT_CONFIRMED_STOCK_RECONCILIATION_REQUIRED',
        jsonb_build_object('payment_intent_id', v_intent.id,
          'pre_order_id', v_order.id, 'product_id', v_order.product_id,
          'reconciliation_id', v_reconciliation_id,
          'product_reserved_quantity', v_product.reserved_quantity,
          'pre_order_reserved_total', v_reserved_total));
      RETURN false;
    END IF;
  END IF;

  IF NOT v_order.stock_reserved THEN
    SELECT p.* INTO v_product
    FROM public.products AS p
    WHERE p.id = v_order.product_id
    FOR UPDATE;

    IF NOT FOUND OR v_product.status <> 'active' THEN
      UPDATE public.payment_intents
      SET failure_code = 'BANK_CREDIT_CONFIRMED_STOCK_UNAVAILABLE',
          updated_at = now()
      WHERE id = v_intent.id;

      INSERT INTO public.audit_logs(user_id, action, event_type, details)
      VALUES (auth.uid(), 'payment.stock_reservation_blocked',
        'BANK_CREDIT_CONFIRMED_STOCK_UNAVAILABLE',
        jsonb_build_object(
          'payment_intent_id', v_intent.id,
          'pre_order_id', v_order.id,
          'product_id', v_order.product_id,
          'reconciliation_id', v_reconciliation_id,
          'product_status', v_product.status
        ));
      RETURN false;
    END IF;

    SELECT COALESCE(sum(po.quantity), 0) INTO v_reserved_total
    FROM public.pre_orders AS po
    WHERE po.product_id = v_product.id
      AND po.stock_reserved = true;

    IF COALESCE(v_product.reserved_quantity, 0) <> v_reserved_total THEN
      UPDATE public.payment_intents
      SET failure_code = 'BANK_CREDIT_CONFIRMED_STOCK_RECONCILIATION_REQUIRED',
          updated_at = now()
      WHERE id = v_intent.id;

      INSERT INTO public.audit_logs(user_id, action, event_type, details)
      VALUES (auth.uid(), 'payment.stock_reservation_blocked',
        'BANK_CREDIT_CONFIRMED_STOCK_RECONCILIATION_REQUIRED',
        jsonb_build_object(
          'payment_intent_id', v_intent.id,
          'pre_order_id', v_order.id,
          'product_id', v_order.product_id,
          'reconciliation_id', v_reconciliation_id,
          'product_reserved_quantity', v_product.reserved_quantity,
          'pre_order_reserved_total', v_reserved_total
        ));
      RETURN false;
    END IF;

    IF COALESCE(v_product.quantity, 0) < v_order.quantity THEN
      UPDATE public.payment_intents
      SET failure_code = 'BANK_CREDIT_CONFIRMED_INSUFFICIENT_STOCK',
          updated_at = now()
      WHERE id = v_intent.id;

      INSERT INTO public.audit_logs(user_id, action, event_type, details)
      VALUES (auth.uid(), 'payment.stock_reservation_blocked',
        'BANK_CREDIT_CONFIRMED_INSUFFICIENT_STOCK',
        jsonb_build_object(
          'payment_intent_id', v_intent.id,
          'pre_order_id', v_order.id,
          'product_id', v_order.product_id,
          'requested_quantity', v_order.quantity,
          'available_quantity', v_product.quantity,
          'reconciliation_id', v_reconciliation_id
        ));
      RETURN false;
    END IF;

    UPDATE public.products
    SET quantity = quantity - v_order.quantity,
        reserved_quantity = reserved_quantity + v_order.quantity,
        updated_at = now()
    WHERE id = v_product.id
      AND quantity >= v_order.quantity;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'STOCK_RESERVATION_RACE_RETRY' USING ERRCODE='40001';
    END IF;

    UPDATE public.pre_orders
    SET stock_reserved = true,
        stock_fully_requested = (v_product.quantity - v_order.quantity = 0),
        reservation_expires_at = NULL,
        updated_at = now()
    WHERE id = v_order.id
      AND stock_reserved = false;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'STOCK_RESERVATION_STATE_CHANGED' USING ERRCODE='40001';
    END IF;
  END IF;

  UPDATE public.payment_intents
  SET status = 'succeeded',
      failure_code = NULL,
      completed_at = now(),
      succeeded_at = now(),
      updated_at = now()
  WHERE id = v_intent.id
    AND status = 'processing';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_STATE_CHANGED' USING ERRCODE='40001';
  END IF;

  UPDATE public.payment_attempts
  SET status = 'succeeded',
      response_payload = COALESCE(response_payload, '{}'::jsonb)
        || jsonb_build_object('reconciliation_id', v_reconciliation_id,
          'reviewed_by', auth.uid(), 'reviewed_at', now()),
      completed_at = now(), updated_at = now()
  WHERE payment_intent_id = v_intent.id AND attempt_number = 1;

  UPDATE public.pre_orders
  SET payment_status = 'paid', updated_at = now()
  WHERE id = v_order.id
    AND user_id = v_intent.user_id
    AND status = 'accepted'
    AND COALESCE(payment_status, 'unpaid') = 'unpaid';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_PAYABLE' USING ERRCODE='23514';
  END IF;

  INSERT INTO public.audit_logs(user_id, action, event_type, details)
  VALUES (auth.uid(), 'payment_intent.reconciled',
    'PAYMENT_CREDIT_INDEPENDENTLY_CONFIRMED',
    jsonb_build_object(
      'payment_intent_id', v_intent.id,
      'pre_order_id', v_order.id,
      'reconciliation_id', v_reconciliation_id,
      'bank_credit_reference', btrim(p_bank_credit_reference),
      'credited_amount', round(p_credited_amount, 2),
      'currency', upper(btrim(p_currency)),
      'recipient_id', p_recipient_id,
      'credited_at', p_credited_at,
      'stock_reserved', true
    ));

  RETURN true;
END;
$function$;

COMMIT;
