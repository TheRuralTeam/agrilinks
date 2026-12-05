-- Canonical web-repository migration for the driver GPS history consumed by
-- both web and mobile. The original definition existed only in mobileagri and
-- was already present in production without this version in the migration ledger.
CREATE TABLE IF NOT EXISTS public.freight_tracking_locations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  freight_load_id uuid NOT NULL REFERENCES public.freight_loads(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_freight_tracking_locations_load_time
  ON public.freight_tracking_locations (freight_load_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_freight_tracking_locations_driver_id
  ON public.freight_tracking_locations (driver_id);

ALTER TABLE public.freight_tracking_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Freight participants can read tracking locations"
  ON public.freight_tracking_locations;
CREATE POLICY "Freight participants can read tracking locations"
ON public.freight_tracking_locations
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.freight_loads fl
    WHERE fl.id = freight_tracking_locations.freight_load_id
      AND (
        fl.driver_id = auth.uid()
        OR fl.supplier_id = auth.uid()
        OR fl.buyer_id = auth.uid()
        OR public.is_root_admin(auth.uid())
        OR public.has_role(auth.uid(), 'admin'::public.app_role)
      )
  )
);

REVOKE ALL ON TABLE public.freight_tracking_locations FROM anon;
REVOKE ALL ON TABLE public.freight_tracking_locations FROM authenticated;
GRANT SELECT ON TABLE public.freight_tracking_locations TO authenticated;

CREATE OR REPLACE FUNCTION public.update_freight_tracking_location(
  p_freight_load_id uuid,
  p_latitude double precision,
  p_longitude double precision
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_load public.freight_loads;
  v_recorded_at timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT *
  INTO v_load
  FROM public.freight_loads
  WHERE id = p_freight_load_id
    AND driver_id = v_user_id
    AND status = 'in_transit';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You are not the assigned driver for this active delivery';
  END IF;

  INSERT INTO public.freight_tracking_locations (
    freight_load_id, driver_id, latitude, longitude
  )
  VALUES (
    p_freight_load_id, v_user_id, p_latitude, p_longitude
  )
  RETURNING recorded_at INTO v_recorded_at;

  DELETE FROM public.freight_tracking_locations
  WHERE freight_load_id = p_freight_load_id
    AND id NOT IN (
      SELECT id
      FROM public.freight_tracking_locations
      WHERE freight_load_id = p_freight_load_id
      ORDER BY recorded_at DESC
      LIMIT 1500
    );

  RETURN v_recorded_at;
END;
$$;

REVOKE ALL ON FUNCTION public.update_freight_tracking_location(uuid,double precision,double precision)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_freight_tracking_location(uuid,double precision,double precision)
  TO authenticated;

COMMENT ON FUNCTION public.update_freight_tracking_location(uuid,double precision,double precision) IS
  'Accepts GPS samples only from the assigned driver while the freight load is in transit; retains the latest 1500 points per load.';
