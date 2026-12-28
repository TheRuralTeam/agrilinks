-- Restore accepted supplier orders to the authenticated driver's dispatch feed
-- without granting drivers direct SELECT access to private preorder records.

CREATE OR REPLACE FUNCTION private.freight_load_preorder_is_accepted_for_driver_feed(
  p_freight_load_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.users u
      JOIN public.freight_loads fl
        ON fl.id = p_freight_load_id
      JOIN public.pre_orders po
        ON po.id = fl.pre_order_id
      WHERE u.id = auth.uid()
        AND u.user_type::text = 'motorista'
        AND u.email_verified IS TRUE
        AND po.status::text = 'accepted'
        AND coalesce(po.payment_status, 'unpaid') = 'unpaid'
        AND EXISTS (
          SELECT 1
          FROM public.driver_licenses dl
          WHERE dl.driver_id = u.id
            AND dl.verification_status = 'approved'
            AND dl.issued_at <= current_date
            AND dl.expires_at >= current_date
        )
        AND EXISTS (
          SELECT 1
          FROM public.driver_vehicles dv
          WHERE dv.driver_id = u.id
            AND dv.is_active IS TRUE
            AND dv.verification_status = 'approved'
            AND dv.capacity_kg >= fl.weight_kg
            AND dv.brakes_ok IS TRUE
            AND dv.tires_ok IS TRUE
            AND dv.lights_ok IS TRUE
            AND dv.body_condition <> 'needs_attention'
            AND dv.maintenance_valid_until >= current_date
            AND dv.inspection_valid_until >= current_date
            AND dv.insurance_valid_until >= current_date
        )
    );
$function$;

REVOKE ALL ON FUNCTION private.freight_load_preorder_is_accepted_for_driver_feed(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.freight_load_preorder_is_accepted_for_driver_feed(uuid)
  TO authenticated;

DROP VIEW IF EXISTS public.driver_available_freight_loads;

CREATE VIEW public.driver_available_freight_loads
WITH (security_invoker = true)
AS
SELECT
  fl.id,
  fl.created_by,
  fl.driver_id,
  fl.contract_id,
  fl.order_id,
  fl.product_id,
  fl.product_name,
  fl.weight_kg,
  fl.origin_label,
  fl.origin_lat,
  fl.origin_lng,
  fl.destination_label,
  fl.destination_lat,
  fl.destination_lng,
  fl.pickup_date,
  fl.offered_price,
  fl.currency,
  fl.status,
  fl.notes,
  fl.accepted_at,
  fl.in_transit_at,
  fl.delivered_at,
  fl.created_at,
  fl.updated_at,
  fl.pre_order_id,
  fl.driver_offered_price,
  fl.driver_price_method,
  fl.driver_quote_status,
  fl.route_distance_km,
  fl.route_duration_minutes,
  fl.supplier_id,
  fl.buyer_id,
  fl.supplier_handover_confirmed_at,
  fl.driver_pickup_confirmed_at,
  fl.driver_delivery_confirmed_at,
  fl.buyer_receipt_confirmed_at,
  fl.driver_arrived_at,
  fl.vehicle_id,
  fl.driver_commitment_confirmed_at,
  fl.buyer_quote_approved,
  fl.supplier_quote_approved,
  fl.pickup_window_start,
  fl.pickup_window_end,
  fl.expected_arrival_at,
  fl.schedule_buffer_before_minutes,
  fl.schedule_buffer_after_minutes,
  fl.schedule_updated_at,
  fl.schedule_updated_by,
  fl.driver_vehicle_id
FROM public.freight_loads fl
WHERE fl.status::text IN ('available', 'open', 'agendado')
  AND fl.driver_id IS NULL
  AND (
    fl.pre_order_id IS NULL
    OR private.freight_load_preorder_is_accepted_for_driver_feed(fl.id)
  )
  AND NOT public.freight_load_has_active_proposal(fl.id);

GRANT SELECT ON public.driver_available_freight_loads TO authenticated;

COMMENT ON FUNCTION private.freight_load_preorder_is_accepted_for_driver_feed(uuid) IS
  'Returns only whether a linked preorder is accepted and a verified motorista has an approved, valid licence and a safe, approved vehicle with sufficient capacity; does not expose preorder data.';
COMMENT ON VIEW public.driver_available_freight_loads IS
  'Only unassigned freight loads with an accepted linked preorder and no buyer-selected or assigned proposal. Preorder status is checked through a narrow SECURITY DEFINER boolean helper so drivers do not need direct preorder SELECT access.';

NOTIFY pgrst, 'reload schema';

-- Retire the legacy driver proposal endpoint. It predates route snapping and
-- pickup-window reservation; all client proposals must use submit_freight_quote.
DO $revoke_legacy_freight_rpc$
BEGIN
  IF to_regprocedure('public.submit_freight_load_proposal(uuid,uuid,numeric)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.submit_freight_load_proposal(uuid, uuid, numeric) FROM PUBLIC, anon, authenticated, service_role';
  END IF;
END;
$revoke_legacy_freight_rpc$;
