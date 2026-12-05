-- Restore the freight event ledger used by the driver, supplier and buyer lifecycle.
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
