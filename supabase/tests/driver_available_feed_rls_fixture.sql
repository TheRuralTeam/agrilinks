CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END;
$roles$;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

CREATE TABLE public.users (
  id uuid PRIMARY KEY,
  user_type text NOT NULL,
  email_verified boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.pre_orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  status text NOT NULL,
  payment_status text
);
ALTER TABLE public.pre_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY preorder_owner_read ON public.pre_orders FOR SELECT TO authenticated
USING (user_id = auth.uid());
GRANT SELECT ON public.pre_orders TO authenticated;

CREATE TABLE public.driver_licenses (
  driver_id uuid PRIMARY KEY,
  verification_status text NOT NULL,
  issued_at date NOT NULL,
  expires_at date NOT NULL
);
CREATE TABLE public.driver_vehicles (
  id uuid PRIMARY KEY,
  driver_id uuid NOT NULL,
  is_active boolean NOT NULL,
  verification_status text NOT NULL,
  capacity_kg numeric NOT NULL,
  brakes_ok boolean NOT NULL,
  tires_ok boolean NOT NULL,
  lights_ok boolean NOT NULL,
  body_condition text NOT NULL,
  maintenance_valid_until date,
  inspection_valid_until date,
  insurance_valid_until date
);
CREATE TABLE public.freight_load_proposals (
  id uuid PRIMARY KEY,
  freight_load_id uuid NOT NULL,
  status text NOT NULL
);
CREATE TABLE public.freight_loads (
  id uuid PRIMARY KEY,
  created_by uuid,
  driver_id uuid,
  contract_id uuid,
  order_id uuid,
  product_id uuid,
  product_name text NOT NULL,
  weight_kg numeric NOT NULL,
  origin_label text NOT NULL,
  origin_lat double precision,
  origin_lng double precision,
  destination_label text NOT NULL,
  destination_lat double precision,
  destination_lng double precision,
  pickup_date date,
  offered_price numeric,
  currency text,
  status text NOT NULL,
  notes text,
  accepted_at timestamptz,
  in_transit_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  pre_order_id uuid,
  driver_offered_price numeric,
  driver_price_method text,
  driver_quote_status text,
  route_distance_km numeric,
  route_duration_minutes integer,
  qr_token text,
  supplier_id uuid,
  buyer_id uuid,
  supplier_handover_confirmed_at timestamptz,
  driver_pickup_confirmed_at timestamptz,
  driver_delivery_confirmed_at timestamptz,
  buyer_receipt_confirmed_at timestamptz,
  driver_arrived_at timestamptz,
  vehicle_id uuid,
  driver_commitment_confirmed_at timestamptz,
  buyer_quote_approved boolean,
  supplier_quote_approved boolean,
  pickup_window_start timestamptz,
  pickup_window_end timestamptz,
  expected_arrival_at timestamptz,
  schedule_buffer_before_minutes integer,
  schedule_buffer_after_minutes integer,
  schedule_updated_at timestamptz,
  schedule_updated_by uuid,
  driver_vehicle_id uuid
);
ALTER TABLE public.freight_loads ENABLE ROW LEVEL SECURITY;
CREATE POLICY available_load_read ON public.freight_loads FOR SELECT TO authenticated
USING (status IN ('available','open','agendado') AND driver_id IS NULL);
GRANT SELECT ON public.freight_loads TO authenticated;
GRANT USAGE ON SCHEMA private TO authenticated, anon;

CREATE OR REPLACE FUNCTION public.freight_load_has_active_proposal(p_freight_load_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN true ELSE EXISTS (
    SELECT 1 FROM public.freight_load_proposals p
    WHERE p.freight_load_id=p_freight_load_id
      AND p.status IN ('selected','approved','legacy_assigned')
  ) END;
$$;
REVOKE ALL ON FUNCTION public.freight_load_has_active_proposal(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.freight_load_has_active_proposal(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_freight_load_proposal(uuid,uuid,numeric)
RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
GRANT EXECUTE ON FUNCTION public.submit_freight_load_proposal(uuid,uuid,numeric) TO authenticated;

INSERT INTO public.users(id,user_type,email_verified) VALUES
 ('10000000-0000-4000-8000-000000000001','motorista',true),
 ('10000000-0000-4000-8000-000000000002','motorista',true);
INSERT INTO public.driver_licenses(driver_id,verification_status,issued_at,expires_at) VALUES
 ('10000000-0000-4000-8000-000000000001','approved',current_date-interval '1 day',current_date+interval '1 year'),
 ('10000000-0000-4000-8000-000000000002','pending_review',current_date-interval '1 day',current_date+interval '1 year');
INSERT INTO public.driver_vehicles(id,driver_id,is_active,verification_status,capacity_kg,brakes_ok,tires_ok,lights_ok,body_condition,maintenance_valid_until,inspection_valid_until,insurance_valid_until) VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',true,'approved',5000,true,true,true,'good',current_date+30,current_date+30,current_date+30),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',true,'approved',5000,true,true,true,'good',current_date+30,current_date+30,current_date+30);
INSERT INTO public.pre_orders(id,user_id,status,payment_status) VALUES
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','accepted','unpaid'),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','accepted','unpaid'),
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','accepted','paid');
INSERT INTO public.freight_loads(id,created_by,product_name,weight_kg,origin_label,destination_label,status,pre_order_id) VALUES
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','Milho elegível',1000,'Huambo','Luanda','available','30000000-0000-4000-8000-000000000001'),
 ('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Capacidade insuficiente',6000,'Huambo','Luanda','available','30000000-0000-4000-8000-000000000002'),
 ('40000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','Já paga',1000,'Huambo','Luanda','available','30000000-0000-4000-8000-000000000003'),
 ('40000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','Proposta escolhida',1000,'Huambo','Luanda','available',NULL);
INSERT INTO public.freight_load_proposals(id,freight_load_id,status) VALUES
 ('50000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000004','selected');
