-- Restore the freight event ledger used by the driver, supplier and buyer lifecycle.
-- Restore the JWT-based AgriLink administrator predicate used by RLS.
CREATE OR REPLACE FUNCTION public.is_agrilink_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT COALESCE(auth.jwt() #>> '{app_metadata,role}' = 'admin', false)
      OR COALESCE(auth.jwt() #>> '{app_metadata,is_admin}' = 'true', false)
      OR lower(COALESCE(auth.jwt() ->> 'email', '')) = 'suporteagrilink@gmail.com';
$function$;

CREATE TABLE IF NOT EXISTS public.freight_load_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  freight_load_id uuid NOT NULL REFERENCES public.freight_loads(id) ON DELETE CASCADE,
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
  ON public.freight_load_events (freight_load_id, created_at);

ALTER TABLE public.freight_load_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Freight participants can read load events"
  ON public.freight_load_events;
CREATE POLICY "Freight participants can read load events"
  ON public.freight_load_events
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.freight_loads l
      WHERE l.id = freight_load_id
        AND (
          l.driver_id = (SELECT auth.uid())
          OR l.supplier_id = (SELECT auth.uid())
          OR l.buyer_id = (SELECT auth.uid())
          OR public.is_agrilink_admin()
        )
    )
  );

REVOKE ALL ON TABLE public.freight_load_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.freight_load_events TO authenticated;
GRANT ALL ON TABLE public.freight_load_events TO service_role;

-- Restore the legacy freight settlement ledger consumed by delivery and payout
-- reconciliation. Client writes remain restricted to the AgriLink admin policy.
CREATE TABLE IF NOT EXISTS public.freight_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  freight_load_id uuid NOT NULL UNIQUE
    REFERENCES public.freight_loads(id) ON DELETE RESTRICT,
  driver_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE RESTRICT,
  currency text NOT NULL DEFAULT 'Kz',
  gross_amount numeric NOT NULL CHECK (gross_amount > 0),
  agrilink_commission numeric NOT NULL CHECK (agrilink_commission >= 0),
  driver_amount numeric NOT NULL CHECK (driver_amount >= 0),
  status text NOT NULL DEFAULT 'awaiting_manual_payout'
    CHECK (status IN ('awaiting_manual_payout', 'paid', 'cancelled')),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  payout_reference text,
  paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE public.freight_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.freight_settlements FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.freight_settlements TO authenticated;
GRANT ALL ON TABLE public.freight_settlements TO service_role;

DROP POLICY IF EXISTS "Freight participants can read settlements"
  ON public.freight_settlements;
CREATE POLICY "Freight participants can read settlements"
  ON public.freight_settlements
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.freight_loads l
      WHERE l.id = freight_load_id
        AND (
          l.driver_id = (SELECT auth.uid())
          OR l.supplier_id = (SELECT auth.uid())
          OR l.buyer_id = (SELECT auth.uid())
          OR public.is_agrilink_admin()
        )
    )
  );

DROP POLICY IF EXISTS "AgriLink admins can update freight settlements"
  ON public.freight_settlements;
CREATE POLICY "AgriLink admins can update freight settlements"
  ON public.freight_settlements
  FOR UPDATE
  TO authenticated
  USING (public.is_agrilink_admin())
  WITH CHECK (public.is_agrilink_admin());

