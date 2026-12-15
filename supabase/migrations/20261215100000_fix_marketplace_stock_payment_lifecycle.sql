-- Correct marketplace stock lifecycle:
-- commercial acceptance does not reserve stock; only independently reconciled bank credit does.
-- Existing production reservations are deliberately preserved for a separate evidence-led reconciliation.
BEGIN;

CREATE OR REPLACE FUNCTION public.guard_pre_order_cancellation_during_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_authorized_reconciliation boolean := false;
BEGIN
  IF NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.quantity IS DISTINCT FROM OLD.quantity THEN
    RAISE EXCEPTION 'A pre-order product and quantity cannot be changed after submission'
      USING ERRCODE = '22023';
  END IF;

  IF OLD.status IN ('rejected','cancelled','completed','concluida','cancelado')
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Final pre-orders cannot be reopened' USING ERRCODE = '22023';
  END IF;

  IF OLD.status = 'accepted' AND NEW.status IN ('pending','aguardando') THEN
    RAISE EXCEPTION 'An accepted pre-order cannot return to a pending state'
      USING ERRCODE = '22023';
  END IF;

  -- The only allowed false -> true transition is the bank-credit reservation
  -- performed by the payment reconciliation RPC, after an independent admin check.
  IF NEW.stock_reserved IS DISTINCT FROM OLD.stock_reserved
     AND NOT (
       (NEW.stock_reserved = true AND OLD.stock_reserved = false
        AND OLD.status = 'accepted' AND NEW.status = 'accepted')
       OR (NEW.stock_reserved = false AND OLD.stock_reserved = true
           AND NEW.status IN ('cancelled','rejected','expired'))
       OR (NEW.stock_reserved = false AND OLD.stock_reserved = true
           AND OLD.status IN ('accepted','completed') AND NEW.status = OLD.status)
       OR (NEW.stock_reserved = false AND OLD.stock_reserved = true
           AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
     ) THEN
    RAISE EXCEPTION 'Stock reservation is managed by the order lifecycle'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.stock_reserved = true AND OLD.stock_reserved = false THEN
    PERFORM public.assert_payment_admin();

    SELECT EXISTS (
      SELECT 1
      FROM public.payment_intents AS pi
      JOIN public.authorized_payment_reconciliations AS apr
        ON apr.payment_intent_id = pi.id
      WHERE pi.pre_order_id = NEW.id
        AND pi.user_id = NEW.user_id
        AND pi.provider_id = 'agrilink_authorized_recipient'
        AND pi.purpose = 'order_payment'
        AND pi.status = 'processing'
    ) INTO v_authorized_reconciliation;

    IF NOT v_authorized_reconciliation THEN
      RAISE EXCEPTION 'BANK_RECONCILIATION_REQUIRED_FOR_STOCK_RESERVATION'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF OLD.status = 'accepted' AND NEW.status IN ('cancelled','rejected')
     AND EXISTS (
       SELECT 1
       FROM public.freight_loads AS fl
       WHERE fl.pre_order_id = OLD.id
         AND fl.status IN ('in_transit','delivered')
     ) THEN
    RAISE EXCEPTION 'An order cannot be cancelled after GPS transport has started'
      USING ERRCODE = '22023';
  END IF;

  -- Do not clear NEW.stock_reserved here. The AFTER status trigger must see
  -- the reservation and invoke the atomic release RPC exactly once.
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_pre_order_status(
  p_order_id uuid,
  p_status text
)
RETURNS TABLE(id uuid, status text, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_order public.pre_orders%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_total numeric;
BEGIN
  IF v_actor_id IS NULL OR NOT (
    public.has_admin_permission(v_actor_id,'manage_orders'::public.admin_permission)
    OR public.is_support_agent(v_actor_id)
  ) THEN
    RAISE EXCEPTION 'Permission denied to manage orders' USING ERRCODE='42501';
  END IF;

  IF p_order_id IS NULL OR p_status NOT IN ('accepted','rejected') THEN
    RAISE EXCEPTION 'Invalid administrative status' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Pre-order not found' USING ERRCODE='P0002'; END IF;
  IF v_order.status NOT IN ('pending','aguardando') THEN
    RAISE EXCEPTION 'Only pending pre-orders can be changed by administration' USING ERRCODE='22023';
  END IF;
  IF v_order.payment_status IS DISTINCT FROM 'unpaid' THEN
    RAISE EXCEPTION 'PRE_ORDER_PAYMENT_STATE_INVALID' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_product
  FROM public.products AS p
  WHERE p.id = v_order.product_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found' USING ERRCODE='P0002'; END IF;

  IF p_status = 'accepted' THEN
    IF v_product.status <> 'active' THEN
      RAISE EXCEPTION 'Product is no longer available' USING ERRCODE='22023';
    END IF;
    IF v_product.price IS NULL OR v_product.price < 0 THEN
      RAISE EXCEPTION 'PRODUCT_PRICE_UNAVAILABLE' USING ERRCODE='22023';
    END IF;
    v_total := v_order.quantity * v_product.price;
  END IF;

  UPDATE public.pre_orders AS po
  SET status = p_status,
      unit_price = CASE WHEN p_status='accepted' THEN v_product.price ELSE po.unit_price END,
      total_price = CASE WHEN p_status='accepted' THEN v_total ELSE po.total_price END,
      updated_at = now()
  WHERE po.id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs(event_type,action,user_id,details)
  VALUES (
    'PRE_ORDER_STATUS_CHANGED',
    'ADMIN_PRE_ORDER_STATUS_CHANGED',
    v_actor_id,
    jsonb_build_object(
      'pre_order_id',p_order_id,
      'new_status',p_status,
      'stock_reserved',v_order.stock_reserved,
      'unit_price',v_order.unit_price,
      'total_price',v_order.total_price
    )
  );

  RETURN QUERY SELECT v_order.id,v_order.status::text,COALESCE(v_order.updated_at,now());
END;
$function$;

CREATE OR REPLACE FUNCTION public.respond_to_pre_order(
  p_order_id uuid,
  p_status text
)
RETURNS TABLE(id uuid, status text, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_order public.pre_orders%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_previous_status text;
  v_total numeric;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
  END IF;
  IF p_order_id IS NULL OR p_status NOT IN ('accepted','rejected') THEN
    RAISE EXCEPTION 'Invalid producer response' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Pre-order not found' USING ERRCODE='P0002'; END IF;

  SELECT * INTO v_product
  FROM public.products AS p
  WHERE p.id = v_order.product_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found' USING ERRCODE='P0002'; END IF;
  IF v_product.user_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Only the product owner can respond to this pre-order' USING ERRCODE='42501';
  END IF;
  IF v_order.status NOT IN ('pending','aguardando') THEN
    RAISE EXCEPTION 'Only pending pre-orders can receive a producer response' USING ERRCODE='22023';
  END IF;
  IF v_order.payment_status IS DISTINCT FROM 'unpaid' THEN
    RAISE EXCEPTION 'PRE_ORDER_PAYMENT_STATE_INVALID' USING ERRCODE='22023';
  END IF;

  IF p_status = 'accepted' THEN
    IF v_product.status <> 'active' THEN
      RAISE EXCEPTION 'Product is no longer available' USING ERRCODE='22023';
    END IF;
    IF v_product.price IS NULL OR v_product.price < 0 THEN
      RAISE EXCEPTION 'PRODUCT_PRICE_UNAVAILABLE' USING ERRCODE='22023';
    END IF;
    v_total := v_order.quantity * v_product.price;
  END IF;

  v_previous_status := v_order.status;

  UPDATE public.pre_orders AS po
  SET status = p_status,
      unit_price = CASE WHEN p_status='accepted' THEN v_product.price ELSE po.unit_price END,
      total_price = CASE WHEN p_status='accepted' THEN v_total ELSE po.total_price END,
      updated_at = now()
  WHERE po.id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs(event_type,action,user_id,details)
  VALUES (
    'PRE_ORDER_STATUS_CHANGED',
    'PRODUCER_PRE_ORDER_RESPONDED',
    v_actor_id,
    jsonb_build_object(
      'pre_order_id',p_order_id,
      'previous_status',v_previous_status,
      'new_status',p_status,
      'stock_reserved',v_order.stock_reserved,
      'unit_price',v_order.unit_price,
      'total_price',v_order.total_price
    )
  );

  RETURN QUERY SELECT v_order.id,v_order.status::text,COALESCE(v_order.updated_at,now());
END;
$function$;

COMMENT ON FUNCTION public.guard_pre_order_cancellation_during_delivery() IS
  'Enforces immutable order quantities, transport cancellation guard, and bank-reconciled-only stock reservation.';

COMMIT;
