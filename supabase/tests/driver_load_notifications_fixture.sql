CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS private;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END;
$$;

CREATE FUNCTION public.submit_freight_quote(
  uuid, text, numeric, numeric, integer
)
RETURNS text
LANGUAGE sql
AS $$ SELECT 'legacy'; $$;
GRANT EXECUTE ON FUNCTION public.submit_freight_quote(uuid,text,numeric,numeric,integer)
  TO authenticated;

CREATE TABLE public.users (
  id uuid PRIMARY KEY,
  user_type text NOT NULL,
  email_verified boolean NOT NULL
);
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  metadata jsonb
);
CREATE TABLE public.driver_licenses (
  driver_id uuid PRIMARY KEY,
  verification_status text NOT NULL,
  issued_at date NOT NULL,
  expires_at date NOT NULL
);
CREATE TABLE public.driver_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
CREATE TABLE public.freight_loads (
  id uuid PRIMARY KEY,
  pre_order_id uuid,
  status text NOT NULL,
  created_by uuid NOT NULL,
  product_name text NOT NULL,
  weight_kg numeric NOT NULL,
  origin_label text NOT NULL,
  destination_label text NOT NULL,
  driver_id uuid,
  vehicle_id uuid,
  driver_quote_status text NOT NULL DEFAULT 'not_offered',
  buyer_quote_approved boolean NOT NULL DEFAULT false,
  supplier_quote_approved boolean NOT NULL DEFAULT false,
  driver_offered_price numeric,
  driver_price_method text,
  route_distance_km numeric,
  route_duration_minutes integer,
  accepted_at timestamptz,
  driver_commitment_confirmed_at timestamptz
);
