-- Reconcile buyer-selected freight, driver availability and completed purchases.
-- Legacy selected proposals must not leave their load in the public dispatch queue.

DO $migration$
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  WITH selected_by_buyer AS (
    SELECT DISTINCT ON (fp.freight_load_id)
      fp.id AS proposal_id
    FROM public.freight_load_proposals fp
    JOIN public.freight_load_proposal_events ev
      ON ev.proposal_id = fp.id
     AND ev.freight_load_id = fp.freight_load_id
     AND ev.event_type = 'selected'
     AND ev.actor_id = fp.buyer_id
    JOIN public.freight_loads fl ON fl.id = fp.freight_load_id
    JOIN public.pre_orders po ON po.id = fp.pre_order_id
    WHERE fp.status = 'selected'
      AND fl.status::text IN ('available', 'open', 'agendado')
      AND fl.driver_id IS NULL
      AND po.status = 'accepted'
      AND coalesce(po.payment_status, 'unpaid') = 'unpaid'
    ORDER BY fp.freight_load_id, ev.created_at DESC, fp.updated_at DESC
  )
  UPDATE public.freight_load_proposals fp
  SET status = 'approved',
      selected_at = coalesce(fp.selected_at, now()),
      updated_at = now()
  FROM selected_by_buyer s
  WHERE fp.id = s.proposal_id;

  WITH selected_by_buyer AS (
    SELECT DISTINCT ON (fp.freight_load_id) fp.*
    FROM public.freight_load_proposals fp
    JOIN public.freight_load_proposal_events ev
      ON ev.proposal_id = fp.id
     AND ev.freight_load_id = fp.freight_load_id
     AND ev.event_type = 'selected'
     AND ev.actor_id = fp.buyer_id
    JOIN public.freight_loads fl ON fl.id = fp.freight_load_id
    WHERE fp.status = 'approved'
      AND fl.status::text IN ('available', 'open', 'agendado')
      AND fl.driver_id IS NULL
    ORDER BY fp.freight_load_id, ev.created_at DESC, fp.updated_at DESC
  )
  UPDATE public.freight_loads fl
  SET driver_id = s.driver_id,
      vehicle_id = s.vehicle_id,
      driver_vehicle_id = s.vehicle_id,
      offered_price = s.price,
      driver_offered_price = s.price,
      driver_price_method = s.price_method,
      driver_quote_status = 'approved',
      buyer_quote_approved = true,
      supplier_quote_approved = true,
      currency = s.currency,
      pickup_window_start = coalesce(s.pickup_window_start, fl.pickup_window_start),
      pickup_window_end = coalesce(s.pickup_window_end, fl.pickup_window_end),
      route_distance_km = coalesce(s.route_distance_km, fl.route_distance_km),
      route_duration_minutes = coalesce(s.route_duration_minutes, fl.route_duration_minutes),
      status = 'accepted',
      accepted_at = coalesce(fl.accepted_at, now()),
      schedule_updated_at = now(),
      updated_at = now()
  FROM selected_by_buyer s
  WHERE fl.id = s.freight_load_id
    AND fl.driver_id IS NULL
    AND fl.status::text IN ('available', 'open', 'agendado');

  INSERT INTO public.freight_load_events (freight_load_id, actor_id, event_type)
  SELECT fl.id, fp.buyer_id, 'accepted'
  FROM public.freight_loads fl
  JOIN public.freight_load_proposals fp
    ON fp.freight_load_id = fl.id
   AND fp.status = 'approved'
  WHERE fl.status = 'accepted'
    AND fl.driver_id = fp.driver_id
    AND EXISTS (
      SELECT 1 FROM public.freight_load_proposal_events ev
      WHERE ev.proposal_id = fp.id
        AND ev.event_type = 'selected'
        AND ev.actor_id = fp.buyer_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.freight_load_events e
      WHERE e.freight_load_id = fl.id AND e.event_type = 'accepted'
    );

  -- Complete only paid deliveries with both parties' confirmations and proof.
  -- This consumes the existing stock reservation through its normal trigger.
  UPDATE public.pre_orders po
  SET status = 'completed',
      updated_at = now()
  FROM public.freight_loads fl
  WHERE fl.pre_order_id = po.id
    AND po.status = 'accepted'
    AND po.payment_status = 'paid'
    AND fl.status = 'delivered'
    AND fl.driver_id IS NOT NULL
    AND fl.supplier_handover_confirmed_at IS NOT NULL
    AND fl.driver_pickup_confirmed_at IS NOT NULL
    AND fl.driver_delivery_confirmed_at IS NOT NULL
    AND fl.buyer_receipt_confirmed_at IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.freight_delivery_evidence de
      WHERE de.freight_load_id = fl.id
        AND de.driver_id = fl.driver_id
    );
END;
$migration$;

-- Detect a buyer-selected/assigned proposal even when RLS hides that proposal
-- from other drivers. The helper returns only a boolean and is invoker-gated.
CREATE OR REPLACE FUNCTION public.freight_load_has_active_proposal(p_freight_load_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN true
    ELSE EXISTS (
      SELECT 1
      FROM public.freight_load_proposals fp
      WHERE fp.freight_load_id = p_freight_load_id
        AND fp.status IN ('selected', 'approved', 'legacy_assigned')
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.freight_load_has_active_proposal(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.freight_load_has_active_proposal(uuid)
  TO authenticated;

-- Separate source for the driver's available tab; keep the existing view for
-- assigned/history loads. RLS on freight_loads remains enforced by invoker.
CREATE OR REPLACE VIEW public.driver_available_freight_loads
WITH (security_invoker = true)
AS
SELECT fl.*
FROM public.freight_loads fl
WHERE fl.status::text IN ('available', 'open', 'agendado')
  AND fl.driver_id IS NULL
  AND (
    fl.pre_order_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.pre_orders po
      WHERE po.id = fl.pre_order_id
        AND po.status = 'accepted'
    )
  )
  AND NOT public.freight_load_has_active_proposal(fl.id);

GRANT SELECT ON public.driver_available_freight_loads TO authenticated;
COMMENT ON VIEW public.driver_available_freight_loads IS
  'Only unassigned freight loads whose linked order remains accepted and which have no buyer-selected or assigned proposal.';
NOTIFY pgrst, 'reload schema';
