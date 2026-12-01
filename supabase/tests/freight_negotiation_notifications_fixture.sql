\set ON_ERROR_STOP on

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END;
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE TABLE public.users (
  id uuid PRIMARY KEY,
  user_type text NOT NULL,
  email_verified boolean NOT NULL DEFAULT false,
  load_capacity_kg numeric
);

CREATE TABLE public.products (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id)
);

CREATE TABLE public.pre_orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id),
  product_id uuid REFERENCES public.products(id),
  status text NOT NULL
);

CREATE TABLE public.freight_loads (
  id uuid PRIMARY KEY,
  pre_order_id uuid REFERENCES public.pre_orders(id),
  status text NOT NULL,
  product_id uuid REFERENCES public.products(id),
  product_name text NOT NULL,
  weight_kg numeric NOT NULL,
  origin_label text NOT NULL,
  destination_label text NOT NULL,
  created_by uuid REFERENCES public.users(id),
  supplier_id uuid REFERENCES public.users(id),
  driver_quote_status text NOT NULL DEFAULT 'not_offered',
  driver_offered_price numeric,
  currency text NOT NULL DEFAULT 'AOA',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.create_freight_load_for_accepted_pre_order()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN NEW;
END;
$$;
