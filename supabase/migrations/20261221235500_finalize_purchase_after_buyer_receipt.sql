-- Buyer acceptance assigns the driver; buyer receipt closes the commercial order.
CREATE OR REPLACE FUNCTION public.confirm_freight_receipt(p_freight_load_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_load public.freight_loads%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads fl
  WHERE fl.id = p_freight_load_id
  FOR UPDATE;

  IF NOT FOUND OR v_load.buyer_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Only the buyer assigned to this load can confirm receipt' USING ERRCODE = '42501';
  END IF;

  IF v_load.status IS DISTINCT FROM 'delivered'
     OR v_load.driver_delivery_confirmed_at IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.freight_delivery_evidence de
       WHERE de.freight_load_id = v_load.id
         AND de.driver_id = v_load.driver_id
     ) THEN
    RAISE EXCEPTION 'Driver delivery evidence is required before buyer receipt confirmation' USING ERRCODE = '40001';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders po
  WHERE po.id = v_load.pre_order_id
  FOR UPDATE;

  IF NOT FOUND OR v_order.user_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'The purchase linked to this delivery was not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.payment_status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'The purchase must be paid before receipt can be finalized' USING ERRCODE = '40001';
  END IF;

  UPDATE public.freight_loads
  SET buyer_receipt_confirmed_at = COALESCE(buyer_receipt_confirmed_at, now()),
      updated_at = now()
  WHERE id = v_load.id;

  UPDATE public.pre_orders
  SET status = 'completed',
      updated_at = now()
  WHERE id = v_order.id
    AND status IS DISTINCT FROM 'completed';

  INSERT INTO public.freight_load_events (freight_load_id, actor_id, event_type)
  SELECT v_load.id, v_actor_id, 'buyer_received'
  WHERE NOT EXISTS (
    SELECT 1 FROM public.freight_load_events e
    WHERE e.freight_load_id = v_load.id
      AND e.event_type = 'buyer_received'
  );

  PERFORM public.create_freight_settlement_if_ready(v_load.id);
END;
$function$;
