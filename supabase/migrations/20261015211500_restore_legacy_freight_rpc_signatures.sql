-- Restore legacy freight RPC signatures that are still present in production.
-- The following migration (20261015211625) revokes/grants their privileges.
-- Keep these definitions in the replay chain so a clean database reaches the
-- same function catalogue before that privilege migration runs.
CREATE OR REPLACE FUNCTION public.advance_freight_load(p_freight_load_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  actor_id uuid := auth.uid();
  current_status text;
  next_status text;
BEGIN
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT l.status INTO current_status
  FROM public.freight_loads l
  WHERE l.id = p_freight_load_id
    AND l.driver_id = actor_id
  FOR UPDATE;

  IF current_status = 'accepted' THEN
    next_status := 'in_transit';
    UPDATE public.freight_loads
    SET status = next_status,
        in_transit_at = now(),
        driver_pickup_confirmed_at = now()
    WHERE id = p_freight_load_id;
    INSERT INTO public.freight_load_events (freight_load_id, actor_id, event_type)
    VALUES (p_freight_load_id, actor_id, 'driver_pickup');
  ELSIF current_status = 'in_transit' THEN
    next_status := 'delivered';
    UPDATE public.freight_loads
    SET status = next_status,
        delivered_at = now(),
        driver_delivery_confirmed_at = now()
    WHERE id = p_freight_load_id;
    INSERT INTO public.freight_load_events (freight_load_id, actor_id, event_type)
    VALUES (p_freight_load_id, actor_id, 'driver_delivery');
  ELSE
    RAISE EXCEPTION 'Freight load is not ready for this transition';
  END IF;

  RETURN next_status;
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_freight_handover(p_freight_load_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  actor_id uuid := auth.uid();
BEGIN
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.freight_loads
  SET supplier_handover_confirmed_at = COALESCE(supplier_handover_confirmed_at, now())
  WHERE id = p_freight_load_id
    AND supplier_id = actor_id
    AND status IN ('accepted', 'in_transit', 'delivered');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the load supplier can confirm handover';
  END IF;

  INSERT INTO public.freight_load_events (freight_load_id, actor_id, event_type)
  SELECT p_freight_load_id, actor_id, 'supplier_handover'
  WHERE NOT EXISTS (
    SELECT 1 FROM public.freight_load_events e
    WHERE e.freight_load_id = p_freight_load_id
      AND e.event_type = 'supplier_handover'
  );

  PERFORM public.create_freight_settlement_if_ready(p_freight_load_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_freight_receipt(p_freight_load_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_load public.freight_loads%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads fl
  WHERE fl.id = p_freight_load_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Freight load not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_load.buyer_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'Only the buyer assigned to this order can confirm receipt' USING ERRCODE = '42501';
  END IF;
  IF v_load.status <> 'delivered'
     OR NOT EXISTS (
       SELECT 1 FROM public.freight_delivery_evidence de
       WHERE de.freight_load_id = v_load.id
         AND de.driver_id = v_load.driver_id
     ) THEN
    RAISE EXCEPTION 'The driver must submit valid delivery evidence before receipt confirmation' USING ERRCODE = '42501';
  END IF;
  IF v_load.buyer_receipt_confirmed_at IS NOT NULL THEN
    RETURN;
  END IF;

  IF v_load.pre_order_id IS NOT NULL THEN
    SELECT po.* INTO v_order
    FROM public.pre_orders po
    WHERE po.id = v_load.pre_order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Linked pre-order not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_order.status NOT IN ('accepted', 'completed')
       OR v_order.payment_status IS DISTINCT FROM 'paid' THEN
      RAISE EXCEPTION 'Only a paid and accepted pre-order can be completed' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.freight_loads
  SET buyer_receipt_confirmed_at = now(), updated_at = now()
  WHERE id = v_load.id AND buyer_receipt_confirmed_at IS NULL;

  INSERT INTO public.order_transaction_events (
    pre_order_id, order_id, freight_load_id, event_type, from_status, to_status, actor_id, metadata
  ) VALUES (
    v_load.pre_order_id, v_load.order_id, v_load.id, 'buyer_receipt_confirmed',
    'delivered', 'buyer_received', v_actor,
    jsonb_build_object('source', 'buyer_confirmation', 'confirmed_at', now())
  );

  INSERT INTO public.freight_load_events (freight_load_id, actor_id, event_type)
  VALUES (v_load.id, v_actor, 'buyer_received');
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_freight_settlement_if_ready(p_freight_load_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_load record;
  v_snapshot jsonb;
  v_gross_amount numeric(15,2);
  v_commission numeric(15,2);
  v_driver_amount numeric(15,2);
  v_currency text;
BEGIN
  SELECT l.id, l.pre_order_id, l.driver_id, l.currency,
         l.offered_price, l.driver_offered_price
  INTO v_load
  FROM public.freight_loads l
  WHERE l.id = p_freight_load_id
    AND l.status = 'delivered'
    AND l.supplier_handover_confirmed_at IS NOT NULL
    AND l.driver_pickup_confirmed_at IS NOT NULL
    AND l.driver_delivery_confirmed_at IS NOT NULL
    AND l.buyer_receipt_confirmed_at IS NOT NULL;
  IF NOT FOUND OR v_load.driver_id IS NULL THEN
    RETURN;
  END IF;

  SELECT pi.financial_snapshot INTO v_snapshot
  FROM public.payment_intents pi
  WHERE pi.pre_order_id = v_load.pre_order_id
    AND pi.purpose = 'order_payment'
    AND pi.status = 'succeeded'
    AND pi.financial_snapshot->>'freight_load_id' = v_load.id::text
  ORDER BY pi.completed_at DESC NULLS LAST, pi.created_at DESC
  LIMIT 1;

  IF v_snapshot IS NOT NULL THEN
    IF v_snapshot->>'freight_gross' IS NULL
       OR v_snapshot->>'freight_commission_amount' IS NULL
       OR v_snapshot->>'driver_net_amount' IS NULL
       OR v_snapshot->>'freight_commission_rate' IS NULL
       OR v_snapshot->>'driver_id' IS NULL
       OR v_snapshot->>'currency' IS DISTINCT FROM 'AOA' THEN
      RAISE EXCEPTION 'INCOMPLETE_FREIGHT_SETTLEMENT_SNAPSHOT' USING ERRCODE = '23514';
    END IF;
    v_gross_amount := round((v_snapshot->>'freight_gross')::numeric, 2);
    v_commission := round((v_snapshot->>'freight_commission_amount')::numeric, 2);
    v_driver_amount := round((v_snapshot->>'driver_net_amount')::numeric, 2);
    v_currency := v_snapshot->>'currency';
    IF (v_snapshot->>'driver_id')::uuid IS DISTINCT FROM v_load.driver_id
       OR round(v_load.driver_offered_price, 2) IS DISTINCT FROM v_gross_amount
       OR v_commission + v_driver_amount <> v_gross_amount
       OR (v_snapshot->>'freight_commission_rate')::numeric NOT BETWEEN 8.00 AND 10.00
       OR v_commission IS DISTINCT FROM round(
         v_gross_amount * (v_snapshot->>'freight_commission_rate')::numeric / 100, 2
       )
       OR v_currency IS DISTINCT FROM 'AOA' THEN
      RAISE EXCEPTION 'FREIGHT_SETTLEMENT_SNAPSHOT_MISMATCH' USING ERRCODE = '23514';
    END IF;
  ELSE
    v_gross_amount := round(coalesce(v_load.offered_price, v_load.driver_offered_price, 0), 2);
    IF v_gross_amount <= 0 THEN
      RETURN;
    END IF;
    v_commission := round(v_gross_amount * 0.08, 2);
    v_driver_amount := round(v_gross_amount - v_commission, 2);
    v_currency := coalesce(nullif(v_load.currency, ''), 'Kz');
  END IF;

  IF v_gross_amount <= 0 OR v_commission < 0 OR v_driver_amount < 0 THEN
    RAISE EXCEPTION 'INVALID_FREIGHT_SETTLEMENT_TOTALS' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.freight_settlements (
    freight_load_id, driver_id, currency, gross_amount,
    agrilink_commission, driver_amount
  )
  VALUES (
    v_load.id, v_load.driver_id, v_currency,
    v_gross_amount, v_commission, v_driver_amount
  )
  ON CONFLICT (freight_load_id) DO NOTHING;
END;
$function$;
