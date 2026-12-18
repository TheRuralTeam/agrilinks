-- The buyer owns the commercial decision for the freight proposal.
-- Supplier approval is not part of assignment; driver/vehicle administrative
-- verification, capacity, safety and schedule validation remain mandatory.

CREATE OR REPLACE FUNCTION public.select_freight_proposal(p_proposal_id uuid)
RETURNS TABLE(id uuid, freight_load_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR p_proposal_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads AS fl
  JOIN public.freight_load_proposals AS proposal ON proposal.freight_load_id = fl.id
  WHERE proposal.id = p_proposal_id
  FOR UPDATE OF fl;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Freight proposal not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor_id IS DISTINCT FROM v_load.buyer_id THEN
    RAISE EXCEPTION 'Only the buyer may select a freight proposal' USING ERRCODE = '42501';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid'
    OR v_load.status NOT IN ('available', 'open', 'agendado')
    OR v_load.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'This order is no longer open for freight selection' USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals AS proposal
  WHERE proposal.id = p_proposal_id AND proposal.freight_load_id = v_load.id
  FOR UPDATE;
  IF NOT FOUND OR v_proposal.status NOT IN ('pending', 'selected') THEN
    RAISE EXCEPTION 'This proposal is no longer available for selection' USING ERRCODE = '40001';
  END IF;

  PERFORM private.assert_driver_freight_schedule_available(
    v_proposal.driver_id, v_load.id, v_proposal.pickup_window_start,
    v_proposal.pickup_window_end, coalesce(v_proposal.route_duration_minutes, 240), 60, 120
  );

  WITH superseded AS (
    UPDATE public.freight_load_proposals AS proposal
    SET status = 'superseded', updated_at = now()
    WHERE proposal.freight_load_id = v_load.id
      AND proposal.status IN ('pending', 'selected')
      AND proposal.id <> v_proposal.id
    RETURNING proposal.id, proposal.freight_load_id, proposal.revision
  )
  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  )
  SELECT superseded.id, superseded.freight_load_id, v_actor_id, 'superseded',
    superseded.revision, jsonb_build_object('reason', 'buyer_selected_another_proposal')
  FROM superseded;

  UPDATE public.freight_load_proposals AS proposal
  SET status = 'approved',
      selected_at = coalesce(proposal.selected_at, now()),
      supplier_responded_at = coalesce(proposal.supplier_responded_at, now()),
      updated_at = now()
  WHERE proposal.id = v_proposal.id
  RETURNING proposal.* INTO v_proposal;

  UPDATE public.freight_loads AS fl
  SET driver_id = v_proposal.driver_id,
      vehicle_id = v_proposal.vehicle_id,
      status = 'accepted',
      accepted_at = now(),
      driver_offered_price = v_proposal.price,
      driver_price_method = v_proposal.price_method,
      driver_quote_status = 'approved',
      buyer_quote_approved = true,
      supplier_quote_approved = true,
      route_distance_km = v_proposal.route_distance_km,
      route_duration_minutes = v_proposal.route_duration_minutes,
      pickup_date = (v_proposal.pickup_window_start at time zone 'Africa/Luanda')::date,
      pickup_window_start = v_proposal.pickup_window_start,
      pickup_window_end = v_proposal.pickup_window_end,
      origin_lat = coalesce(fl.origin_lat, v_proposal.resolved_origin_lat),
      origin_lng = coalesce(fl.origin_lng, v_proposal.resolved_origin_lng),
      destination_lat = coalesce(fl.destination_lat, v_proposal.resolved_destination_lat),
      destination_lng = coalesce(fl.destination_lng, v_proposal.resolved_destination_lng),
      driver_commitment_confirmed_at = v_proposal.driver_commitment_confirmed_at,
      updated_at = now()
  WHERE fl.id = v_load.id
  RETURNING fl.* INTO v_load;

  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  ) VALUES
    (v_proposal.id, v_load.id, v_actor_id, 'selected', v_proposal.revision,
      jsonb_build_object('price', v_proposal.price, 'assignment_policy', 'buyer_decides_no_supplier_veto')),
    (v_proposal.id, v_load.id, v_actor_id, 'assigned', v_proposal.revision,
      jsonb_build_object('driver_id', v_proposal.driver_id, 'vehicle_id', v_proposal.vehicle_id));

  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (v_proposal.supplier_id, 'freight_quote_approved',
      'Motorista seleccionado pelo comprador',
      'O comprador seleccionou o motorista e aceitou o preço proposto. A atribuição foi registada; prepara a entrega da carga após a confirmação do pagamento.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/perfil?tab=orders')),
    (v_proposal.driver_id, 'freight_quote_approved',
      'Proposta seleccionada e carga atribuída',
      'O comprador seleccionou a tua proposta. O motorista e o veículo foram atribuídos. Aguarda a confirmação financeira antes de iniciar a viagem.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/cargas'));

  RETURN QUERY SELECT v_proposal.id, v_load.id, v_proposal.status;
END;
$function$;

ALTER TABLE public.freight_loads
  ALTER COLUMN supplier_quote_approved SET DEFAULT true;

UPDATE public.freight_loads
SET supplier_quote_approved = true
WHERE supplier_quote_approved IS DISTINCT FROM true
  AND pre_order_id IS NOT NULL;

-- The legacy supplier-response endpoint can no longer reject or veto a driver.
CREATE OR REPLACE FUNCTION public.respond_to_freight_proposal(p_proposal_id uuid, p_approved boolean)
RETURNS TABLE(id uuid, freight_load_id uuid, driver_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_proposal_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_approved IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Supplier rejection of a buyer-selected driver is not permitted' USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION 'Freight assignment is performed atomically by the buyer through select_freight_proposal' USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION public.respond_to_freight_proposal(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_freight_proposal(uuid, boolean) TO authenticated;

-- Historical selected proposals are assigned by the same policy. Rows that are
-- no longer eligible remain untouched and can be handled through the normal
-- buyer flow; no payment state or settlement is changed here.
DO $$
DECLARE
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
BEGIN
  FOR v_proposal IN
    SELECT p.*
    FROM public.freight_load_proposals p
    JOIN public.freight_loads fl ON fl.id = p.freight_load_id
    JOIN public.pre_orders po ON po.id = p.pre_order_id
    WHERE p.status = 'selected'
      AND fl.driver_id IS NULL
      AND fl.status IN ('available', 'open', 'agendado')
      AND po.status = 'accepted'
      AND coalesce(po.payment_status, 'unpaid') = 'unpaid'
    FOR UPDATE OF p
  LOOP
    PERFORM private.assert_driver_freight_schedule_available(
      v_proposal.driver_id, v_proposal.freight_load_id,
      v_proposal.pickup_window_start, v_proposal.pickup_window_end,
      coalesce(v_proposal.route_duration_minutes, 240), 60, 120
    );

    UPDATE public.freight_load_proposals
    SET status = 'approved',
        selected_at = coalesce(selected_at, now()),
        supplier_responded_at = coalesce(supplier_responded_at, now()),
        updated_at = now()
    WHERE id = v_proposal.id
    RETURNING * INTO v_proposal;

    UPDATE public.freight_loads fl
    SET driver_id = v_proposal.driver_id,
        vehicle_id = v_proposal.vehicle_id,
        status = 'accepted',
        accepted_at = now(),
        driver_offered_price = v_proposal.price,
        driver_price_method = v_proposal.price_method,
        driver_quote_status = 'approved',
        buyer_quote_approved = true,
        supplier_quote_approved = true,
        route_distance_km = v_proposal.route_distance_km,
        route_duration_minutes = v_proposal.route_duration_minutes,
        pickup_date = (v_proposal.pickup_window_start at time zone 'Africa/Luanda')::date,
        pickup_window_start = v_proposal.pickup_window_start,
        pickup_window_end = v_proposal.pickup_window_end,
        origin_lat = coalesce(fl.origin_lat, v_proposal.resolved_origin_lat),
        origin_lng = coalesce(fl.origin_lng, v_proposal.resolved_origin_lng),
        destination_lat = coalesce(fl.destination_lat, v_proposal.resolved_destination_lat),
        destination_lng = coalesce(fl.destination_lng, v_proposal.resolved_destination_lng),
        driver_commitment_confirmed_at = v_proposal.driver_commitment_confirmed_at,
        updated_at = now()
    WHERE fl.id = v_proposal.freight_load_id
    RETURNING * INTO v_load;

    INSERT INTO public.freight_load_proposal_events (
      proposal_id, freight_load_id, actor_id, event_type, revision, metadata
    ) VALUES
      (v_proposal.id, v_load.id, v_proposal.buyer_id, 'selected', v_proposal.revision,
        jsonb_build_object('source', 'production_backfill', 'assignment_policy', 'buyer_decides_no_supplier_veto')),
      (v_proposal.id, v_load.id, v_proposal.buyer_id, 'assigned', v_proposal.revision,
        jsonb_build_object('driver_id', v_proposal.driver_id, 'vehicle_id', v_proposal.vehicle_id, 'source', 'production_backfill'));

    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES
      (v_proposal.buyer_id, 'freight_quote_approved',
        'Motorista atribuído',
        'A proposta que seleccionaste foi atribuída automaticamente. O pagamento continua pendente de confirmação.',
        jsonb_build_object('pre_order_id', v_proposal.pre_order_id, 'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id, 'path', '/minhas-compras')),
      (v_proposal.driver_id, 'freight_quote_approved',
        'Carga atribuída',
        'A tua proposta seleccionada pelo comprador foi atribuída. Aguarda a confirmação financeira antes de iniciar a viagem.',
        jsonb_build_object('pre_order_id', v_proposal.pre_order_id, 'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id, 'path', '/cargas')),
      (v_proposal.supplier_id, 'freight_quote_approved',
        'Motorista seleccionado pelo comprador',
        'O comprador seleccionou o motorista e aceitou o preço proposto. Prepara a entrega da carga após a confirmação do pagamento.',
        jsonb_build_object('pre_order_id', v_proposal.pre_order_id, 'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id, 'path', '/perfil?tab=orders'));
  END LOOP;
END $$;
