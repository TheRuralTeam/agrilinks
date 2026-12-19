-- Buyer acceptance is the authoritative approval of the transport quote.
-- Do not write a false supplier-response timestamp or require a supplier response
-- after the buyer has accepted the proposal.
DO $migration$
DECLARE
  function_sql text;
BEGIN
  function_sql := pg_get_functiondef(
    'private.enforce_approved_driver_freight_assignment()'::regprocedure
  );
  function_sql := replace(
    function_sql,
    'AND approved_proposal.supplier_responded_at IS NOT NULL',
    ''
  );
  function_sql := replace(
    function_sql,
    'buyer selection, supplier approval and a valid agreed freight price',
    'buyer acceptance of the proposal and a valid agreed freight price'
  );
  IF function_sql = pg_get_functiondef(
    'private.enforce_approved_driver_freight_assignment()'::regprocedure
  ) THEN
    RAISE EXCEPTION 'Expected marketplace assignment trigger guard was not found';
  END IF;
  EXECUTE function_sql;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.select_freight_proposal(p_proposal_id uuid)
RETURNS TABLE(id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  actor_id uuid := auth.uid();
  proposal_row public.freight_load_proposals%rowtype;
  load_row public.freight_loads%rowtype;
BEGIN
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING errcode = '42501';
  END IF;
  SELECT fp.* INTO proposal_row
  FROM public.freight_load_proposals fp
  WHERE fp.id = p_proposal_id
  FOR UPDATE;
  IF NOT FOUND OR proposal_row.buyer_id IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'Only the buyer can select this freight proposal' USING errcode = '42501';
  END IF;
  SELECT fl.* INTO load_row
  FROM public.freight_loads fl
  WHERE fl.id = proposal_row.freight_load_id
  FOR UPDATE;
  IF NOT FOUND OR load_row.status::text NOT IN ('open','available','agendado')
     OR load_row.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'Freight load is no longer available' USING errcode = '40001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.pre_orders po
    WHERE po.id = proposal_row.pre_order_id AND po.user_id = actor_id
      AND po.status = 'accepted' AND coalesce(po.payment_status,'unpaid') = 'unpaid'
  ) THEN
    RAISE EXCEPTION 'The order is not eligible for freight proposals' USING errcode = '40001';
  END IF;
  IF proposal_row.status NOT IN ('pending','selected') THEN
    RAISE EXCEPTION 'This proposal can no longer be selected' USING errcode = '40001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.driver_vehicles v
    WHERE v.id = proposal_row.vehicle_id AND v.driver_id = proposal_row.driver_id
      AND v.is_active AND v.verification_status = 'approved'
      AND v.capacity_kg >= load_row.weight_kg AND v.brakes_ok AND v.tires_ok
      AND v.lights_ok AND v.body_condition <> 'needs_attention'
      AND v.maintenance_valid_until >= current_date
      AND v.inspection_valid_until >= current_date
      AND v.insurance_valid_until >= current_date
  ) THEN
    RAISE EXCEPTION 'The proposed vehicle is no longer eligible' USING errcode = '40001';
  END IF;
  UPDATE public.freight_load_proposals fp
  SET status = 'superseded', updated_at = now()
  WHERE fp.freight_load_id = proposal_row.freight_load_id
    AND fp.id <> proposal_row.id AND fp.status IN ('pending','selected');
  UPDATE public.freight_load_proposals fp
  SET status = 'approved',
      selected_at = coalesce(fp.selected_at, now()),
      supplier_responded_at = NULL,
      updated_at = now()
  WHERE fp.id = proposal_row.id;
  UPDATE public.freight_loads fl
  SET driver_id = proposal_row.driver_id,
      vehicle_id = proposal_row.vehicle_id,
      driver_vehicle_id = proposal_row.vehicle_id,
      offered_price = proposal_row.price,
      driver_offered_price = proposal_row.price,
      driver_price_method = proposal_row.price_method,
      driver_quote_status = 'approved',
      buyer_quote_approved = true,
      supplier_quote_approved = true,
      currency = proposal_row.currency,
      status = 'accepted',
      accepted_at = coalesce(fl.accepted_at, now())
  WHERE fl.id = proposal_row.freight_load_id
    AND fl.driver_id IS NULL
    AND fl.status::text IN ('open','available','agendado');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Freight load was assigned to another driver' USING errcode = '40001';
  END IF;
  INSERT INTO public.freight_load_proposal_events
    (proposal_id,freight_load_id,actor_id,event_type,revision,metadata)
  VALUES (proposal_row.id,proposal_row.freight_load_id,actor_id,'selected',
    proposal_row.revision,jsonb_build_object('price',proposal_row.price,'assignment_confirmed',true));
  INSERT INTO public.freight_load_events(freight_load_id,actor_id,event_type)
  VALUES(proposal_row.freight_load_id,actor_id,'accepted');
  RETURN QUERY SELECT proposal_row.id,'approved'::text;
END;
$function$;
