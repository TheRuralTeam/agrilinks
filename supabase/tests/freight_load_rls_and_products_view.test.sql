\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END;
$roles$;

DO $enum$
BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin','support_agent','buyer','seller');
EXCEPTION WHEN duplicate_object THEN NULL;
END;
$enum$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT p_user_id = '10000000-0000-0000-0000-000000000099'::uuid
    AND p_role = 'admin'::public.app_role;
$$;

CREATE OR REPLACE FUNCTION public.is_agrilink_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT false;
$$;

CREATE TABLE public.pre_orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL
);
CREATE TABLE public.orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL
);
CREATE TABLE public.products (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL
);
CREATE TABLE public.freight_loads (
  id uuid PRIMARY KEY,
  status text NOT NULL,
  driver_id uuid,
  created_by uuid,
  buyer_id uuid,
  supplier_id uuid,
  pre_order_id uuid,
  order_id uuid,
  product_id uuid,
  contract_id uuid,
  product_name text,
  weight_kg numeric,
  origin_label text,
  origin_lat numeric,
  origin_lng numeric,
  destination_label text,
  destination_lat numeric,
  destination_lng numeric,
  pickup_date date,
  offered_price numeric,
  currency text,
  notes text,
  accepted_at timestamptz,
  in_transit_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  driver_offered_price numeric,
  driver_price_method text,
  driver_quote_status text,
  buyer_quote_approved boolean NOT NULL DEFAULT false,
  supplier_quote_approved boolean NOT NULL DEFAULT true,
  route_distance_km numeric,
  route_duration_minutes integer,
  supplier_handover_confirmed_at timestamptz,
  driver_pickup_confirmed_at timestamptz,
  driver_delivery_confirmed_at timestamptz,
  buyer_receipt_confirmed_at timestamptz,
  driver_arrived_at timestamptz,
  vehicle_id uuid,
  driver_commitment_confirmed_at timestamptz,
  qr_token text
);

ALTER TABLE public.freight_loads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can view freight loads"
ON public.freight_loads FOR SELECT TO authenticated USING (true);

CREATE POLICY "Freight participants can read their loads"
ON public.freight_loads FOR SELECT TO authenticated
USING (status='open' OR buyer_id=(SELECT auth.uid()));

CREATE POLICY "Pre-order buyers can view linked freight loads"
ON public.freight_loads FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.pre_orders po
    WHERE po.id=freight_loads.pre_order_id AND po.user_id=(SELECT auth.uid())
  )
);

CREATE POLICY "AgriLink admins can read dashboard freight_loads"
ON public.freight_loads FOR SELECT TO authenticated
USING (public.is_agrilink_admin());

CREATE OR REPLACE FUNCTION public.get_freight_load_qr_details(p_qr_token text)
RETURNS TABLE (
  id uuid, display_id text, product_name text, weight_kg numeric,
  origin_label text, destination_label text, pickup_date date,
  offered_price numeric, currency text, status text, notes text,
  route_distance_km numeric, route_duration_minutes integer,
  pre_order_id uuid, order_display_id text, order_status text,
  payment_status text, buyer_name text, buyer_phone text,
  driver_name text, driver_phone text
)
LANGUAGE sql
SECURITY DEFINER
AS $
  SELECT fl.id, fl.id::text, fl.product_name, fl.weight_kg,
    fl.origin_label, fl.destination_label, fl.pickup_date,
    fl.offered_price, fl.currency, fl.status, fl.notes,
    fl.route_distance_km, fl.route_duration_minutes,
    fl.pre_order_id, NULL::text, NULL::text, NULL::text,
    NULL::text, NULL::text, NULL::text, NULL::text
  FROM public.freight_loads fl
  WHERE fl.qr_token=p_qr_token;
$;

CREATE VIEW public.products_public AS SELECT * FROM public.products;

GRANT SELECT, INSERT ON public.freight_loads TO anon, authenticated;
GRANT SELECT ON public.pre_orders, public.orders, public.products TO authenticated;

INSERT INTO public.pre_orders(id,user_id)
VALUES ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');

INSERT INTO public.freight_loads(id,status,driver_id,buyer_id,pre_order_id)
VALUES
 ('30000000-0000-0000-0000-000000000001','available',NULL,NULL,NULL),
 ('30000000-0000-0000-0000-000000000002','accepted','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001'),
 ('30000000-0000-0000-0000-000000000003','open','10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003',NULL);

\i supabase/migrations/20261201170000_harden_freight_load_visibility_and_products_view.sql

BEGIN;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;

DO $test$
DECLARE
  visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM public.freight_loads;
  IF visible_count <> 2 THEN
    RAISE EXCEPTION 'buyer should see only public unassigned loads and their own load; saw %', visible_count;
  END IF;
END;
$test$;

RESET ROLE;

DO $assert$
BEGIN
  IF has_table_privilege('anon','public.freight_loads','SELECT')
    OR has_table_privilege('anon','public.freight_loads','INSERT') THEN
    RAISE EXCEPTION 'anonymous role still has freight_loads privileges';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='freight_loads'
      AND cmd='SELECT' AND (qual IS NULL OR trim(qual)='true')
  ) THEN
    RAISE EXCEPTION 'permissive freight_loads SELECT policy remains';
  END IF;

  IF has_column_privilege('authenticated','public.freight_loads','qr_token','SELECT') THEN
    RAISE EXCEPTION 'authenticated role can read qr_token';
  END IF;
  IF NOT has_column_privilege('authenticated','public.freight_loads','buyer_quote_approved','SELECT') THEN
    RAISE EXCEPTION 'buyer quote approval field is not readable';
  END IF;
  IF pg_get_function_result('public.get_freight_load_qr_details_by_id(uuid)'::regprocedure) ILIKE '%qr_token%' THEN
    RAISE EXCEPTION 'QR details RPC exposes the capability token';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='products_public'
      AND coalesce(c.reloptions,'{}') @> ARRAY['security_invoker=true']
  ) THEN
    RAISE EXCEPTION 'products_public view does not use security_invoker';
  END IF;
END;
$assert$;

ROLLBACK;
