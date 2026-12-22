-- Buyer selection is the final commercial decision for marketplace freight.
-- Supplier acceptance of the pre-order already authorizes fulfilment; no second
-- supplier veto is allowed after the buyer selects a driver's offer.

ALTER TABLE public.freight_loads
  ALTER COLUMN supplier_quote_approved SET DEFAULT TRUE;

DO $guard$
DECLARE
  v_definition text;
  v_original text;
BEGIN
  SELECT pg_get_functiondef('private.enforce_approved_driver_freight_assignment()'::regprocedure)
  INTO v_definition;

  v_original := v_definition;
  v_definition := replace(v_definition,
    'OR NEW.supplier_quote_approved IS DISTINCT FROM TRUE', '');
  v_definition := replace(v_definition,
    'AND approved_proposal.supplier_responded_at IS NOT NULL', '');
  v_definition := replace(v_definition,
    'buyer selection, supplier approval and a valid agreed freight price',
    'buyer selection and a valid agreed freight price');

  IF v_definition = v_original
    OR position('supplier_responded_at IS NOT NULL' IN v_definition) > 0
    OR position('NEW.supplier_quote_approved IS DISTINCT FROM TRUE' IN v_definition) > 0 THEN
    RAISE EXCEPTION 'MARKETPLACE_ASSIGNMENT_GUARD_REWRITE_NOT_APPLIED';
  END IF;

  EXECUTE v_definition;
END;
$guard$;

DROP FUNCTION public.select_freight_proposal(uuid);

CREATE FUNCTION public.select_freight_proposal(p_proposal_id uuid)
RETURNS TABLE(id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
  FROM public.freight_loads fl
  JOIN public.freight_load_proposals proposal
    ON proposal.freight_load_id = fl.id
  WHERE proposal.id = p_proposal_id
  FOR UPDATE OF fl;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Freight proposal not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor_id IS DISTINCT FROM v_load.buyer_id THEN
    RAISE EXCEPTION 'Only the buyer may select a freight proposal' USING ERRCODE = '42501';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;

  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid'
    OR v_load.status NOT IN ('available', 'open', 'agendado')
    OR v_load.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'This order is no longer open for freight selection' USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals proposal
  WHERE proposal.id = p_proposal_id
    AND proposal.freight_load_id = v_load.id
  FOR UPDATE;

  IF NOT FOUND OR v_proposal.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'This proposal is no longer available for selection' USING ERRCODE = '40001';
  END IF;

  PERFORM private.assert_driver_freight_schedule_available(
    v_proposal.driver_id, v_load.id,
    v_proposal.pickup_window_start, v_proposal.pickup_window_end,
    coalesce(v_proposal.route_duration_minutes, 240), 60, 120
  );

  UPDATE public.freight_load_proposals proposal
  SET status = 'approved',
      selected_at = now(),
      updated_at = now()
  WHERE proposal.id = v_proposal.id
  RETURNING proposal.* INTO v_proposal;

  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  ) VALUES (
    v_proposal.id, v_load.id, v_actor_id, 'selected', v_proposal.revision,
    jsonb_build_object('price', v_proposal.price, 'final_buyer_decision', true)
  );

  -- The buyer's selection assigns the driver atomically. Supplier approval is
  -- represented by the supplier's earlier acceptance of this pre-order.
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
      pickup_window_start = coalesce(v_proposal.pickup_window_start, fl.pickup_window_start),
      pickup_window_end = coalesce(v_proposal.pickup_window_end, fl.pickup_window_end),
      route_distance_km = coalesce(v_proposal.route_distance_km, fl.route_distance_km),
      route_duration_minutes = coalesce(v_proposal.route_duration_minutes, fl.route_duration_minutes),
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
  ) VALUES (
    v_proposal.id, v_load.id, v_actor_id, 'assigned', v_proposal.revision,
    jsonb_build_object('driver_id', v_proposal.driver_id, 'vehicle_id', v_proposal.vehicle_id)
  );

  WITH closed_proposals AS (
    UPDATE public.freight_load_proposals proposal
    SET status = 'superseded', updated_at = now()
    WHERE proposal.freight_load_id = v_load.id
      AND proposal.id <> v_proposal.id
      AND proposal.status IN ('pending', 'selected')
    RETURNING proposal.id, proposal.freight_load_id, proposal.revision
  )
  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  )
  SELECT closed_proposals.id, closed_proposals.freight_load_id, v_actor_id,
    'superseded', closed_proposals.revision,
    jsonb_build_object('reason', 'buyer_selected_another_driver')
  FROM closed_proposals;

  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (v_proposal.buyer_id, 'freight_quote_approved',
      'Acordo de transporte fechado',
      'A proposta foi aceite e o motorista atribuído. Podes avançar para o pagamento à AgriLink.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/pagamento/' || v_proposal.pre_order_id::text)),
    (v_proposal.driver_id, 'freight_quote_approved',
      'Proposta aprovada e carga atribuída',
      'O comprador aceitou a tua proposta. A carga e o veículo foram atribuídos; aguarda a confirmação do pagamento antes da recolha.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/cargas')),
    (v_proposal.supplier_id, 'freight_quote_update',
      'Motorista seleccionado pelo comprador',
      'O comprador seleccionou o motorista e fechou o transporte da encomenda.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/perfil?tab=orders'));

  RETURN QUERY SELECT v_proposal.id, v_proposal.status;
END;
$function$;

-- Keep the old supplier RPC as a read-only compatibility endpoint. It cannot
-- approve, reject, unassign or otherwise reverse the buyer's final decision.
CREATE OR REPLACE FUNCTION public.respond_to_freight_proposal(
  p_proposal_id uuid,
  p_approved boolean
)
RETURNS TABLE(id uuid, freight_load_id uuid, driver_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR p_proposal_id IS NULL OR p_approved IS NULL THEN
    RAISE EXCEPTION 'Invalid freight proposal response' USING ERRCODE = '42501';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals proposal
  WHERE proposal.id = p_proposal_id
  FOR UPDATE;

  IF NOT FOUND OR v_actor_id IS DISTINCT FROM v_proposal.supplier_id THEN
    RAISE EXCEPTION 'Only the linked supplier may inspect this freight proposal' USING ERRCODE = '42501';
  END IF;

  IF p_approved IS FALSE THEN
    RAISE EXCEPTION 'SUPPLIER_CANNOT_VETO_BUYER_SELECTED_DRIVER' USING ERRCODE = '42501';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads fl
  WHERE fl.id = v_proposal.freight_load_id;

  IF NOT FOUND
    OR v_proposal.status IS DISTINCT FROM 'approved'
    OR v_load.driver_id IS DISTINCT FROM v_proposal.driver_id
    OR v_load.status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'The buyer has not completed this freight selection' USING ERRCODE = '40001';
  END IF;

  RETURN QUERY
  SELECT v_proposal.id, v_proposal.freight_load_id, v_proposal.driver_id, v_proposal.status;
END;
$function$;

REVOKE ALL ON FUNCTION public.select_freight_proposal(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.select_freight_proposal(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.respond_to_freight_proposal(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_freight_proposal(uuid, boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
