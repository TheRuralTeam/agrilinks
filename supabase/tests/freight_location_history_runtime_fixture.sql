-- Minimal isolated schema for exercising the GPS RPC without production data.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS auth;

DO $roles$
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
$roles$;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $function$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$function$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_agrilink_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $function$
  SELECT false;
$function$;

CREATE TABLE public.freight_loads (
  id uuid PRIMARY KEY,
  created_by uuid NOT NULL,
  driver_id uuid,
  supplier_id uuid,
  buyer_id uuid,
  status text NOT NULL
);

CREATE TABLE public.freight_load_locations (
  freight_load_id uuid PRIMARY KEY REFERENCES public.freight_loads(id) ON DELETE CASCADE,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  accuracy_m double precision,
  speed_mps double precision,
  heading_deg double precision,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.freight_loads TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.freight_load_locations TO authenticated;
