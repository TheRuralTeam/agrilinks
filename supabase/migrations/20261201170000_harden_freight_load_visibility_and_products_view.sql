-- Restrict freight-load reads to public unassigned listings and actual participants.
-- The public products view must apply the underlying products RLS policies.
BEGIN;

DROP POLICY IF EXISTS "Authenticated can view freight loads"
  ON public.freight_loads;
DROP POLICY IF EXISTS "Freight participants can read their loads"
  ON public.freight_loads;

CREATE POLICY "Marketplace and freight participants can read their loads"
ON public.freight_loads
FOR SELECT
TO authenticated
USING (
  (
    status = ANY (ARRAY['open'::text, 'available'::text, 'agendado'::text])
    AND driver_id IS NULL
  )
  OR created_by = (SELECT auth.uid())
  OR driver_id = (SELECT auth.uid())
  OR supplier_id = (SELECT auth.uid())
  OR buyer_id = (SELECT auth.uid())
  OR EXISTS (
    SELECT 1
    FROM public.pre_orders AS po
    WHERE po.id = freight_loads.pre_order_id
      AND po.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1
    FROM public.orders AS o
    WHERE o.id = freight_loads.order_id
      AND o.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1
    FROM public.products AS p
    WHERE p.id = freight_loads.product_id
      AND p.user_id = (SELECT auth.uid())
  )
  OR public.is_agrilink_admin()
  OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  OR public.has_role((SELECT auth.uid()), 'support_agent'::public.app_role)
);

-- Anonymous sessions do not browse or create freight loads.
REVOKE ALL ON TABLE public.freight_loads FROM PUBLIC, anon;
REVOKE SELECT ON TABLE public.freight_loads FROM authenticated;

-- Column-level grants deliberately exclude qr_token. Avoid SELECT * in clients.
GRANT SELECT (
  id, created_by, driver_id, contract_id, order_id, product_id, product_name,
  weight_kg, origin_label, origin_lat, origin_lng, destination_label,
  destination_lat, destination_lng, pickup_date, offered_price, currency,
  status, notes, accepted_at, in_transit_at, delivered_at, created_at, updated_at,
  pre_order_id, driver_offered_price, driver_price_method, driver_quote_status,
  buyer_quote_approved, supplier_quote_approved, route_distance_km,
  route_duration_minutes, supplier_id, buyer_id, supplier_handover_confirmed_at,
  driver_pickup_confirmed_at, driver_delivery_confirmed_at,
  buyer_receipt_confirmed_at, driver_arrived_at, vehicle_id,
  driver_commitment_confirmed_at
) ON TABLE public.freight_loads TO authenticated;
GRANT INSERT ON TABLE public.freight_loads TO authenticated;

CREATE OR REPLACE FUNCTION public.get_freight_load_qr_details_by_id(p_freight_load_id uuid)
RETURNS TABLE (
  id uuid, display_id text, product_name text, weight_kg numeric,
  origin_label text, destination_label text, pickup_date date,
  offered_price numeric, currency text, status text, notes text,
  route_distance_km numeric, route_duration_minutes integer,
  pre_order_id uuid, order_display_id text, order_status text,
  payment_status text, buyer_name text, buyer_phone text,
  driver_name text, driver_phone text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $qr$
DECLARE
  v_qr_token text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT fl.qr_token INTO v_qr_token
  FROM public.freight_loads fl
  WHERE fl.id = p_freight_load_id;

  IF NOT FOUND OR v_qr_token IS NULL THEN
    RAISE EXCEPTION 'FREIGHT_LOAD_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY
  SELECT
    details.id, details.display_id, details.product_name, details.weight_kg,
    details.origin_label, details.destination_label, details.pickup_date,
    details.offered_price, details.currency, details.status, details.notes,
    details.route_distance_km, details.route_duration_minutes,
    details.pre_order_id, details.order_display_id, details.order_status,
    details.payment_status, details.buyer_name, details.buyer_phone,
    details.driver_name, details.driver_phone
  FROM public.get_freight_load_qr_details(v_qr_token) details;
END;
$qr$;

REVOKE ALL ON FUNCTION public.get_freight_load_qr_details_by_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_freight_load_qr_details_by_id(uuid) TO authenticated;

COMMENT ON FUNCTION public.get_freight_load_qr_details_by_id(uuid) IS
  'Returns participant-authorized freight QR details by load ID without disclosing the QR capability token.';

-- Preserve public product discovery while enforcing products table RLS.
ALTER VIEW public.products_public SET (security_invoker = true);

DO $assert$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='freight_loads'
      AND cmd='SELECT'
      AND roles @> ARRAY['authenticated']::name[]
      AND (qual IS NULL OR trim(qual)='true')
  ) THEN
    RAISE EXCEPTION 'A permissive freight_loads SELECT policy remains';
  END IF;

  IF has_table_privilege('anon','public.freight_loads','SELECT')
    OR has_table_privilege('anon','public.freight_loads','INSERT') THEN
    RAISE EXCEPTION 'Anonymous freight_loads privileges remain';
  END IF;

  IF has_column_privilege('authenticated','public.freight_loads','qr_token','SELECT') THEN
    RAISE EXCEPTION 'Authenticated users can still read the QR capability token';
  END IF;
  IF NOT has_column_privilege('authenticated','public.freight_loads','buyer_quote_approved','SELECT')
    OR NOT has_column_privilege('authenticated','public.freight_loads','supplier_quote_approved','SELECT') THEN
    RAISE EXCEPTION 'Freight quote approval fields are not readable by authenticated users';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public'
      AND c.relname='products_public'
      AND coalesce(c.reloptions,'{}') @> ARRAY['security_invoker=true']
  ) THEN
    RAISE EXCEPTION 'products_public is not security_invoker';
  END IF;
END;
$assert$;

COMMIT;
