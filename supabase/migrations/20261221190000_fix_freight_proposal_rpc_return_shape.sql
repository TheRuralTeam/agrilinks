-- Keep the stable proposal RPC aligned with the freight proposal table shape.
-- The pickup-window migration added two columns to freight_load_proposals;
-- SELECT proposal.* then returned more columns than this RPC declared.
-- Drop/recreate is required because PostgreSQL cannot change a TABLE return type
-- with CREATE OR REPLACE FUNCTION.
BEGIN;

DROP FUNCTION IF EXISTS public.get_my_freight_proposals();

CREATE FUNCTION public.get_my_freight_proposals()
RETURNS TABLE(
  id uuid,
  freight_load_id uuid,
  pre_order_id uuid,
  buyer_id uuid,
  supplier_id uuid,
  driver_id uuid,
  vehicle_id uuid,
  driver_display_name text,
  vehicle_display_name text,
  product_name text,
  weight_kg numeric,
  origin_label text,
  destination_label text,
  currency text,
  price numeric,
  price_method text,
  route_distance_km numeric,
  route_duration_minutes integer,
  resolved_origin_lat double precision,
  resolved_origin_lng double precision,
  resolved_destination_lat double precision,
  resolved_destination_lng double precision,
  snapped_origin_lat double precision,
  snapped_origin_lng double precision,
  snapped_destination_lat double precision,
  snapped_destination_lng double precision,
  driver_commitment_confirmed_at timestamptz,
  revision integer,
  status text,
  selected_at timestamptz,
  supplier_responded_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  pickup_window_start timestamptz,
  pickup_window_end timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT
    proposal.id,
    proposal.freight_load_id,
    proposal.pre_order_id,
    proposal.buyer_id,
    proposal.supplier_id,
    proposal.driver_id,
    proposal.vehicle_id,
    proposal.driver_display_name,
    proposal.vehicle_display_name,
    proposal.product_name,
    proposal.weight_kg,
    proposal.origin_label,
    proposal.destination_label,
    proposal.currency,
    proposal.price,
    proposal.price_method,
    proposal.route_distance_km,
    proposal.route_duration_minutes,
    proposal.resolved_origin_lat,
    proposal.resolved_origin_lng,
    proposal.resolved_destination_lat,
    proposal.resolved_destination_lng,
    proposal.snapped_origin_lat,
    proposal.snapped_origin_lng,
    proposal.snapped_destination_lat,
    proposal.snapped_destination_lng,
    proposal.driver_commitment_confirmed_at,
    proposal.revision,
    proposal.status,
    proposal.selected_at,
    proposal.supplier_responded_at,
    proposal.created_at,
    proposal.updated_at,
    proposal.pickup_window_start,
    proposal.pickup_window_end
  FROM public.freight_load_proposals AS proposal
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND (
      proposal.buyer_id = (SELECT auth.uid())
      OR proposal.driver_id = (SELECT auth.uid())
      OR (
        proposal.supplier_id = (SELECT auth.uid())
        AND (
          proposal.status IN ('selected', 'approved', 'rejected', 'legacy_assigned')
          OR (proposal.status = 'superseded' AND proposal.supplier_responded_at IS NOT NULL)
        )
      )
      OR public.is_agrilink_admin()
    )
  ORDER BY proposal.created_at DESC, proposal.id;
$function$;

REVOKE ALL ON FUNCTION public.get_my_freight_proposals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_freight_proposals() TO authenticated;

COMMIT;
