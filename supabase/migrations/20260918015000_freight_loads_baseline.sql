-- Reconstruct the production freight_loads table before logistics-email
-- triggers and later freight workflows reference it. The table was present
-- in production but had no tracked creation migration in the clean chain.
-- vehicle_id is intentionally added by the later driver-vehicle migration.
CREATE TABLE IF NOT EXISTS public.freight_loads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES public.users(id),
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
  qr_token text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  supplier_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  buyer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  supplier_handover_confirmed_at timestamptz,
  driver_pickup_confirmed_at timestamptz,
  driver_delivery_confirmed_at timestamptz,
  buyer_receipt_confirmed_at timestamptz,
  driver_arrived_at timestamptz,
  driver_commitment_confirmed_at timestamptz,
  buyer_quote_approved boolean NOT NULL DEFAULT false,
  supplier_quote_approved boolean NOT NULL DEFAULT true,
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

CREATE UNIQUE INDEX IF NOT EXISTS freight_loads_pre_order_id_uidx
  ON public.freight_loads (pre_order_id)
  WHERE pre_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS freight_loads_pre_order_idx
  ON public.freight_loads (pre_order_id)
  WHERE pre_order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_freight_loads_qr_token
  ON public.freight_loads (qr_token);

ALTER TABLE public.freight_loads ENABLE ROW LEVEL SECURITY;

-- Reconstruct the append-only freight event ledger. Later driver and delivery
-- RPCs write to this table, and the admin freight console reads it. It was
-- present in production but missing from the tracked clean-install baseline.
CREATE TABLE IF NOT EXISTS public.freight_load_events (
  id bigserial PRIMARY KEY,
  freight_load_id uuid NOT NULL
    REFERENCES public.freight_loads(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL
    CHECK (event_type IN (
      'accepted',
      'supplier_handover',
      'driver_pickup',
      'driver_departure',
      'driver_delivery',
      'buyer_received'
    )),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS freight_load_events_load_created_idx
  ON public.freight_load_events (freight_load_id, created_at DESC);

ALTER TABLE public.freight_load_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.freight_load_events FROM anon, authenticated;
GRANT SELECT ON public.freight_load_events TO authenticated;

DROP POLICY IF EXISTS "Freight participants can read load events"
  ON public.freight_load_events;
CREATE POLICY "Freight participants can read load events"
  ON public.freight_load_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.freight_loads AS l
      WHERE l.id = freight_load_events.freight_load_id
        AND (
          l.driver_id = (SELECT auth.uid())
          OR l.supplier_id = (SELECT auth.uid())
          OR l.buyer_id = (SELECT auth.uid())
          OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
        )
    )
  );

-- Writes are performed by the existing SECURITY DEFINER freight RPCs.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE
  ON public.freight_load_events FROM anon, authenticated;
