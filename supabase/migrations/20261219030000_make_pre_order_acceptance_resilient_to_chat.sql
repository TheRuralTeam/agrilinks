-- Keep supplier acceptance atomic and independent from optional legacy chat provisioning.
-- A chat failure must never roll back a valid commercial decision.

CREATE OR REPLACE FUNCTION private.ensure_buyer_supplier_conversation_on_acceptance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_supplier_id uuid;
  v_low uuid;
  v_high uuid;
  v_pair_key text;
  v_conversation_id uuid;
BEGIN
  IF NEW.status::text <> 'accepted'
     OR OLD.status::text IS NOT DISTINCT FROM NEW.status::text THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT p.user_id
      INTO v_supplier_id
    FROM public.products AS p
    WHERE p.id = NEW.product_id;

    IF NEW.user_id IS NULL OR v_supplier_id IS NULL OR NEW.user_id = v_supplier_id THEN
      RAISE EXCEPTION 'BUYER_SUPPLIER_CONVERSATION_PARTICIPANTS_INVALID'
        USING ERRCODE = '23514';
    END IF;

    v_low := pg_catalog.least(NEW.user_id, v_supplier_id);
    v_high := pg_catalog.greatest(NEW.user_id, v_supplier_id);
    v_pair_key := v_low::text || ':' || v_high::text;

    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_pair_key, 0)
    );

    SELECT c.id
      INTO v_conversation_id
    FROM public.conversations AS c
    WHERE
      (c.user_id = v_low AND c.participant_id = v_high)
      OR (c.user_id = v_high AND c.participant_id = v_low)
      OR (c.user_id = v_low AND c.peer_user_id = v_high)
      OR (c.user_id = v_high AND c.peer_user_id = v_low)
      OR EXISTS (
        SELECT 1
        FROM public.messages AS m
        WHERE m.conversation_id = c.id
          AND (
            (m.sender_id = v_low AND m.receiver_id = v_high)
            OR (m.sender_id = v_high AND m.receiver_id = v_low)
          )
      )
    ORDER BY c.last_timestamp DESC NULLS LAST, c.created_at ASC
    LIMIT 1;

    IF v_conversation_id IS NULL THEN
      INSERT INTO public.conversations (
        user_id, participant_id, peer_user_id, title, last_timestamp, unread_count
      )
      VALUES (
        v_low, v_high, v_high, 'Conversa', pg_catalog.now(), 0
      )
      RETURNING id INTO v_conversation_id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- The conversation is auxiliary; preserve the already-valid order transition.
    RAISE WARNING 'Buyer/supplier conversation provisioning skipped for pre-order % (SQLSTATE %, %)',
      NEW.id, SQLSTATE, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.respond_to_pre_order(p_order_id uuid, p_status text)
RETURNS TABLE(id uuid, status text, updated_at timestamp with time zone)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_order public.pre_orders%rowtype;
  v_product public.products%rowtype;
  v_previous_status text;
  v_total numeric;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING errcode='42501';
  END IF;
  IF p_order_id IS NULL OR p_status NOT IN ('accepted','rejected') THEN
    RAISE EXCEPTION 'Invalid producer response' USING errcode='22023';
  END IF;

  SELECT * INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pre-order not found' USING errcode='P0002';
  END IF;

  SELECT * INTO v_product
  FROM public.products AS p
  WHERE p.id = v_order.product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING errcode='P0002';
  END IF;

  IF v_product.user_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Only the product owner can respond to this pre-order' USING errcode='42501';
  END IF;

  IF v_order.status NOT IN ('pending','aguardando') THEN
    RAISE EXCEPTION 'Only pending pre-orders can receive a producer response' USING errcode='22023';
  END IF;

  IF v_order.payment_status IS DISTINCT FROM 'unpaid' THEN
    RAISE EXCEPTION 'PRE_ORDER_PAYMENT_STATE_INVALID' USING errcode='22023';
  END IF;

  IF p_status = 'accepted' THEN
    IF v_product.status <> 'active' THEN
      RAISE EXCEPTION 'Product is no longer available' USING errcode='22023';
    END IF;
    IF v_product.price IS NULL OR v_product.price < 0 THEN
      RAISE EXCEPTION 'PRODUCT_PRICE_UNAVAILABLE' USING errcode='22023';
    END IF;
    v_total := v_order.quantity * v_product.price;
  END IF;

  v_previous_status := v_order.status;

  UPDATE public.pre_orders AS po
  SET status = p_status,
      unit_price = CASE WHEN p_status='accepted' THEN v_product.price ELSE po.unit_price END,
      total_price = CASE WHEN p_status='accepted' THEN v_total ELSE po.total_price END,
      updated_at = pg_catalog.now()
  WHERE po.id = p_order_id
  RETURNING * INTO v_order;

  -- Conversation creation is handled by an isolated AFTER trigger. It cannot
  -- abort this commercial transition if chat provisioning is unavailable.
  INSERT INTO public.audit_logs(event_type,action,user_id,details)
  VALUES (
    'PRE_ORDER_STATUS_CHANGED',
    'PRODUCER_PRE_ORDER_RESPONDED',
    v_actor_id,
    pg_catalog.jsonb_build_object(
      'pre_order_id',p_order_id,
      'previous_status',v_previous_status,
      'new_status',p_status,
      'stock_reserved',v_order.stock_reserved,
      'unit_price',v_order.unit_price,
      'total_price',v_order.total_price,
      'conversation_provisioned_by_trigger',p_status='accepted'
    )
  );

  RETURN QUERY
    SELECT v_order.id,v_order.status::text,coalesce(v_order.updated_at,pg_catalog.now());
END;
$function$;

REVOKE ALL ON FUNCTION public.respond_to_pre_order(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_pre_order(uuid,text) TO authenticated;
