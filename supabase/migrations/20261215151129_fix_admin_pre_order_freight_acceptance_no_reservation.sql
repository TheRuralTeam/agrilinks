-- Administrative acceptance is commercial only. Stock is reserved only by the
-- independent bank-credit reconciliation RPC; pre-order reservations never expire.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_accept_pre_order_with_freight(
  p_order_id uuid,
  p_freight_price numeric
)
RETURNS TABLE(id uuid, status text, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_order public.pre_orders%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_load_id uuid;
  v_previous_status text;
  v_total numeric;
BEGIN
  IF v_actor_id IS NULL OR NOT (
    public.has_admin_permission(v_actor_id, 'manage_orders'::public.admin_permission)
    OR public.is_support_agent(v_actor_id)
  ) THEN
    RAISE EXCEPTION 'Permission denied to manage orders' USING ERRCODE = '42501';
  END IF;

  IF p_order_id IS NULL OR p_freight_price IS NULL
     OR p_freight_price < 0 OR p_freight_price > 1000000000000 THEN
    RAISE EXCEPTION 'Preço de frete inválido' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = p_order_id AND po.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pré-compra não encontrada ou removida para a lixeira' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.status NOT IN ('pending', 'aguardando', 'expired') THEN
    RAISE EXCEPTION 'PRE_ORDER_STATUS_NOT_ELIGIBLE: estado actual %', v_order.status USING ERRCODE = '22023';
  END IF;
  IF v_order.payment_status IS DISTINCT FROM 'unpaid' THEN
    RAISE EXCEPTION 'PRE_ORDER_PAYMENT_STATE_INVALID: só é possível aceitar pré-compras ainda não pagas' USING ERRCODE = '22023';
  END IF;
  IF v_order.quantity IS NULL OR v_order.quantity <= 0 THEN
    RAISE EXCEPTION 'PRE_ORDER_QUANTITY_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_product
  FROM public.products AS p
  WHERE p.id = v_order.product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_product.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'PRODUCT_NOT_AVAILABLE: o produto já não está activo' USING ERRCODE = '22023';
  END IF;
  IF v_product.price IS NULL OR v_product.price < 0 THEN
    RAISE EXCEPTION 'PRODUCT_PRICE_UNAVAILABLE' USING ERRCODE = '22023';
  END IF;

  v_previous_status := v_order.status;
  v_total := v_order.quantity * v_product.price;

  -- Preserve any legacy reservation flag for evidence-led reconciliation.
  -- Do not create or release a reservation during commercial acceptance.
  UPDATE public.pre_orders AS po
  SET status = 'accepted',
      unit_price = v_product.price,
      total_price = v_total,
      reservation_expires_at = NULL,
      updated_at = now()
  WHERE po.id = p_order_id
  RETURNING po.* INTO v_order;

  SELECT fl.id INTO v_load_id
  FROM public.freight_loads AS fl
  WHERE fl.pre_order_id = p_order_id
  ORDER BY fl.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_load_id IS NULL THEN
    RAISE EXCEPTION 'FREIGHT_LOAD_CREATION_FAILED: a carga logística não foi criada' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.freight_loads AS fl
  SET offered_price = p_freight_price,
      updated_at = now(),
      notes = concat_ws(E'\\n', nullif(fl.notes, ''), 'Frete definido pela administração da AgriLink.')
  WHERE fl.id = v_load_id;

  UPDATE public.orders AS o
  SET transport_fee = p_freight_price,
      updated_at = now()
  WHERE o.pre_order_id = p_order_id;

  INSERT INTO public.audit_logs(event_type, action, user_id, details)
  VALUES (
    'PRE_ORDER_STATUS_CHANGED',
    'ADMIN_ACCEPTED_PRE_ORDER_AND_SET_FREIGHT',
    v_actor_id,
    jsonb_build_object(
      'pre_order_id', p_order_id,
      'previous_status', v_previous_status,
      'new_status', 'accepted',
      'freight_load_id', v_load_id,
      'freight_price', p_freight_price,
      'unit_price', v_order.unit_price,
      'total_price', v_order.total_price,
      'legacy_stock_reserved', v_order.stock_reserved,
      'reservation_expires_at', null
    )
  );

  RETURN QUERY SELECT v_order.id, v_order.status::text, coalesce(v_order.updated_at, now());
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_accept_pre_order_with_freight(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_accept_pre_order_with_freight(uuid, numeric) TO authenticated;

COMMENT ON FUNCTION public.admin_accept_pre_order_with_freight(uuid, numeric) IS
  'Admin commercial acceptance and freight pricing only; stock is reserved exclusively after independent bank-credit reconciliation and never expires.';

COMMIT;
