-- Preserve the commercial unit agreed at checkout.
-- New pre-orders do not expire: stock is not reserved until independent bank-credit confirmation.
-- Historical rows remain NULL when their original unit cannot be reconstructed safely.
BEGIN;

ALTER TABLE public.pre_orders
  ADD COLUMN IF NOT EXISTS product_unit_snapshot text;

COMMENT ON COLUMN public.pre_orders.product_unit_snapshot IS
  'Unidade comercial do produto no instante da criação da pré-compra. NULL identifica registos históricos sem snapshot verificável.';

CREATE OR REPLACE FUNCTION public.prevent_pre_order_unit_snapshot_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF OLD.product_unit_snapshot IS DISTINCT FROM NEW.product_unit_snapshot THEN
    RAISE EXCEPTION 'PRE_ORDER_UNIT_SNAPSHOT_IMMUTABLE'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_pre_orders_unit_snapshot_immutable ON public.pre_orders;
CREATE TRIGGER trg_pre_orders_unit_snapshot_immutable
  BEFORE UPDATE OF product_unit_snapshot ON public.pre_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_pre_order_unit_snapshot_mutation();

REVOKE ALL ON FUNCTION public.prevent_pre_order_unit_snapshot_mutation()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_marketplace_pre_order(
  p_product_id uuid,
  p_quantity numeric,
  p_location text,
  p_delivery_lat double precision DEFAULT NULL::double precision,
  p_delivery_lng double precision DEFAULT NULL::double precision,
  p_idempotency_key uuid DEFAULT NULL::uuid
)
RETURNS TABLE(
  id uuid,
  product_id uuid,
  quantity numeric,
  unit_price numeric,
  total_price numeric,
  status text,
  reservation_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_product public.products%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
  v_total numeric;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='42501';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 OR p_quantity <> trunc(p_quantity) THEN
    RAISE EXCEPTION 'INVALID_QUANTITY' USING ERRCODE='22023';
  END IF;

  IF p_location IS NULL OR length(btrim(p_location)) < 3 THEN
    RAISE EXCEPTION 'DELIVERY_LOCATION_REQUIRED' USING ERRCODE='22023';
  END IF;

  IF (p_delivery_lat IS NULL) <> (p_delivery_lng IS NULL) THEN
    RAISE EXCEPTION 'DELIVERY_COORDINATES_PAIR_REQUIRED' USING ERRCODE='22023';
  END IF;

  IF p_delivery_lat IS NOT NULL AND (
    p_delivery_lat NOT BETWEEN -90 AND 90 OR
    p_delivery_lng NOT BETWEEN -180 AND 180
  ) THEN
    RAISE EXCEPTION 'DELIVERY_COORDINATES_INVALID' USING ERRCODE='22023';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT po.* INTO v_order
    FROM public.pre_orders AS po
    WHERE po.idempotency_key = p_idempotency_key
      AND po.user_id = v_user_id
    LIMIT 1;

    IF FOUND THEN
      RETURN QUERY SELECT
        v_order.id::uuid, v_order.product_id::uuid, v_order.quantity::numeric,
        v_order.unit_price::numeric, v_order.total_price::numeric, v_order.status::text,
        v_order.reservation_expires_at::timestamptz;
      RETURN;
    END IF;
  END IF;

  SELECT p.* INTO v_product
  FROM public.products AS p
  WHERE p.id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE='P0002';
  END IF;

  IF v_product.status <> 'active' THEN
    RAISE EXCEPTION 'PRODUCT_NOT_AVAILABLE' USING ERRCODE='22023';
  END IF;

  IF v_product.user_id = v_user_id THEN
    RAISE EXCEPTION 'SELLER_CANNOT_BUY_OWN_PRODUCT' USING ERRCODE='42501';
  END IF;

  IF p_quantity > COALESCE(v_product.quantity, 0) THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK:%', COALESCE(v_product.quantity, 0)
      USING ERRCODE='22023';
  END IF;

  IF p_quantity < COALESCE(v_product.min_order_quantity, 1) THEN
    RAISE EXCEPTION 'MIN_ORDER_QUANTITY:%', COALESCE(v_product.min_order_quantity, 1)
      USING ERRCODE='22023';
  END IF;

  IF v_product.location_lat IS NULL OR v_product.location_lng IS NULL THEN
    RAISE EXCEPTION 'PRODUCT_ORIGIN_COORDINATES_REQUIRED' USING ERRCODE='22023';
  END IF;

  v_total := p_quantity * v_product.price;

  INSERT INTO public.pre_orders(
    product_id, user_id, quantity, location, total_price, status,
    payment_status, destination_lat, destination_lng, stock_reserved,
    reservation_expires_at, unit_price, idempotency_key, product_unit_snapshot
  )
  VALUES(
    p_product_id, v_user_id, p_quantity::integer, btrim(p_location),
    v_total, 'pending', 'unpaid', p_delivery_lat, p_delivery_lng, false,
    NULL, v_product.price, p_idempotency_key,
    COALESCE(NULLIF(btrim(v_product.sale_unit), ''), 'kg')
  )
  RETURNING * INTO v_order;

  RETURN QUERY SELECT
    v_order.id::uuid, v_order.product_id::uuid, v_order.quantity::numeric,
    v_order.unit_price::numeric, v_order.total_price::numeric, v_order.status::text,
    v_order.reservation_expires_at::timestamptz;

EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT po.* INTO v_order
      FROM public.pre_orders AS po
      WHERE po.idempotency_key = p_idempotency_key
        AND po.user_id = v_user_id
      LIMIT 1;

      IF FOUND THEN
        RETURN QUERY SELECT
          v_order.id::uuid, v_order.product_id::uuid, v_order.quantity::numeric,
          v_order.unit_price::numeric, v_order.total_price::numeric, v_order.status::text,
          v_order.reservation_expires_at::timestamptz;
        RETURN;
      END IF;
    END IF;
    RAISE;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_marketplace_pre_order(uuid,numeric,text,double precision,double precision,uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_marketplace_pre_order(uuid,numeric,text,double precision,double precision,uuid)
  TO authenticated;

COMMIT;
