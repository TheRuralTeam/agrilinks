-- Reconstructed baseline for the freight event ledger.
--
-- Recovery provenance:
-- public.freight_load_events exists in the linked Supabase catalog and the
-- supplied schema snapshot, and earlier driver workflow migrations write to
-- it. No active migration creates the table. Definition and participant read
-- policy are reconstructed from the read-only catalog.

CREATE TABLE IF NOT EXISTS public.freight_load_events (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  freight_load_id uuid NOT NULL REFERENCES public.freight_loads(id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  event_type text NOT NULL
    CHECK (event_type IN (
      'accepted',
      'supplier_handover',
      'driver_pickup',
      'driver_departure',
      'driver_delivery',
      'buyer_received'
    )),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT freight_load_events_pkey PRIMARY KEY (id)
);

ALTER TABLE public.freight_load_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.freight_load_events TO authenticated;
GRANT ALL ON TABLE public.freight_load_events TO service_role;

DROP POLICY IF EXISTS "Freight participants can read load events" ON public.freight_load_events;
CREATE POLICY "Freight participants can read load events"
ON public.freight_load_events
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.freight_loads AS l
    WHERE l.id = freight_load_events.freight_load_id
      AND (
        l.driver_id = auth.uid()
        OR l.supplier_id = auth.uid()
        OR l.buyer_id = auth.uid()
        OR public.is_agrilink_admin()
      )
  )
);
