-- Reconstructed baseline for public.freight_loads.
-- The production table exists, but its original CREATE TABLE migration is absent
-- from the committed migration chain. The definition below is based on a
-- read-only inspection of the production catalog (columns, defaults, FKs,
-- checks and indexes) on 2026-12-08.
--
-- This migration is intended to make clean local replay deterministic.
-- CREATE TABLE IF NOT EXISTS leaves the existing production table and its data
-- untouched; do not use this historical baseline as a production repair without
-- first reconciling the remote migration ledger.

CREATE TABLE IF NOT EXISTS public.freight_loads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES public.users(id),
  buyer_id uuid REFERENCES public.users(id),
  supplier_id uuid REFERENCES public.users(id),
  driver_id uuid REFERENCES public.users(id),
  contract_id uuid REFERENCES public.digital_contracts(id),
  order_id uuid REFERENCES public.orders(id),
  product_id uuid REFERENCES public.products(id),
  product_name text NOT NULL,
  weight_kg numeric NOT NULL DEFAULT 0,
  origin_label text NOT NULL,
  origin_lat double precision,
  origin_lng double precision,
  destination_label text NOT NULL,
  destination_lat double precision,
  destination_lng double precision,
  pickup_date date,
  offered_price numeric,
  currency text NOT NULL DEFAULT 'Kz',
  status text NOT NULL DEFAULT 'agendado',
  notes text,
  accepted_at timestamptz,
  in_transit_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  pre_order_id uuid REFERENCES public.pre_orders(id) ON DELETE CASCADE,
  driver_offered_price numeric,
  driver_price_method text,
  driver_quote_status text NOT NULL DEFAULT 'not_offered',
  route_distance_km numeric,
  route_duration_minutes integer,
  CONSTRAINT freight_loads_driver_offered_price_check
    CHECK (driver_offered_price IS NULL OR (driver_offered_price >= 0.01 AND driver_offered_price <= 1000000000000)),
  CONSTRAINT freight_loads_driver_price_method_check
    CHECK (driver_price_method IS NULL OR driver_price_method IN ('manual', 'suggested')),
  CONSTRAINT freight_loads_driver_quote_status_check
    CHECK (driver_quote_status IN ('not_offered', 'pending_buyer_approval', 'approved', 'rejected')),
  CONSTRAINT freight_loads_route_distance_check
    CHECK (route_distance_km IS NULL OR route_distance_km > 0),
  CONSTRAINT freight_loads_route_duration_check
    CHECK (route_duration_minutes IS NULL OR route_duration_minutes > 0)
);

CREATE INDEX IF NOT EXISTS freight_loads_pre_order_idx
  ON public.freight_loads(pre_order_id)
  WHERE pre_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS freight_loads_pre_order_id_uidx
  ON public.freight_loads(pre_order_id)
  WHERE pre_order_id IS NOT NULL;

COMMENT ON TABLE public.freight_loads IS
  'Freight dispatch and delivery lifecycle. Base schema reconstructed from the production catalog for clean migration replay.';
