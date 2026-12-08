-- Reconstructed baseline for public.freight_loads.
--
-- Recovery provenance:
-- The first committed downstream dependency is
-- 20260918020000_route_logistics_emails.sql, which creates a trigger on this
-- table. No original CREATE TABLE migration exists in the repository.
-- This baseline is reconstructed from the linked project's read-only catalog,
-- the user-provided schema-only dump, and later ALTER TABLE migrations.
--
-- The following columns are intentionally NOT created here because their
-- owning migrations add them later:
--   qr_token (20261007070000)
--   driver_arrived_at (20261014110000; also guarded by 20261123120000)
--   supplier_handover_confirmed_at, driver_delivery_confirmed_at,
--     buyer_receipt_confirmed_at (20261123120000)
--   buyer_quote_approved, supplier_quote_approved (20261124180000)
--   vehicle_id (20261126180102)
--   driver_commitment_confirmed_at (20261126233809)
--
-- This is not claimed to be the original historical DDL.

CREATE TABLE public.freight_loads (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL,
  driver_id uuid,
  contract_id uuid,
  order_id uuid,
  product_id uuid,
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
  currency text NOT NULL DEFAULT 'Kz'::text,
  status text NOT NULL DEFAULT 'agendado'::text,
  notes text,
  accepted_at timestamptz,
  in_transit_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  pre_order_id uuid,
  driver_offered_price numeric,
  driver_price_method text,
  driver_quote_status text NOT NULL DEFAULT 'not_offered'::text,
  route_distance_km numeric,
  route_duration_minutes integer,
  supplier_id uuid,
  buyer_id uuid,
  driver_pickup_confirmed_at timestamptz,
  CONSTRAINT freight_loads_pkey PRIMARY KEY (id),
  CONSTRAINT freight_loads_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES public.users(id),
  CONSTRAINT freight_loads_driver_id_fkey
    FOREIGN KEY (driver_id) REFERENCES public.users(id),
  CONSTRAINT freight_loads_contract_id_fkey
    FOREIGN KEY (contract_id) REFERENCES public.digital_contracts(id),
  CONSTRAINT freight_loads_order_id_fkey
    FOREIGN KEY (order_id) REFERENCES public.orders(id),
  CONSTRAINT freight_loads_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id),
  CONSTRAINT freight_loads_pre_order_id_fkey
    FOREIGN KEY (pre_order_id) REFERENCES public.pre_orders(id) ON DELETE CASCADE,
  CONSTRAINT freight_loads_supplier_id_fkey
    FOREIGN KEY (supplier_id) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT freight_loads_buyer_id_fkey
    FOREIGN KEY (buyer_id) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT freight_loads_driver_offered_price_check
    CHECK (
      driver_offered_price IS NULL
      OR (driver_offered_price >= 0.01 AND driver_offered_price <= 1000000000000)
    ),
  CONSTRAINT freight_loads_driver_price_method_check
    CHECK (driver_price_method IS NULL OR driver_price_method IN ('manual', 'suggested')),
  CONSTRAINT freight_loads_driver_quote_status_check
    CHECK (driver_quote_status IN ('not_offered', 'pending_buyer_approval', 'approved', 'rejected')),
  CONSTRAINT freight_loads_route_distance_check
    CHECK (route_distance_km IS NULL OR route_distance_km > 0),
  CONSTRAINT freight_loads_route_duration_check
    CHECK (route_duration_minutes IS NULL OR route_duration_minutes > 0)
);

CREATE UNIQUE INDEX freight_loads_pre_order_id_uidx
  ON public.freight_loads USING btree (pre_order_id)
  WHERE pre_order_id IS NOT NULL;

CREATE INDEX freight_loads_pre_order_idx
  ON public.freight_loads USING btree (pre_order_id)
  WHERE pre_order_id IS NOT NULL;

ALTER TABLE public.freight_loads ENABLE ROW LEVEL SECURITY;

-- This helper exists in the linked schema and is used by later admin policies.
-- Keep authorization based on trusted app_metadata/JWT claims, never user_metadata.
CREATE OR REPLACE FUNCTION public.is_agrilink_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT COALESCE(auth.jwt() #>> '{app_metadata,role}' = 'admin', false)
    OR COALESCE(auth.jwt() #>> '{app_metadata,is_admin}' = 'true', false)
    OR lower(COALESCE(auth.jwt() ->> 'email', '')) = 'suporteagrilink@gmail.com';
$function$;

CREATE POLICY "AgriLink admins can read dashboard freight_loads"
  ON public.freight_loads
  FOR SELECT
  TO authenticated
  USING (public.is_agrilink_admin());

CREATE POLICY "Owner or admin can delete freight loads"
  ON public.freight_loads
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = created_by
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );

CREATE POLICY "Owner or assigned driver can update freight loads"
  ON public.freight_loads
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = created_by
    OR auth.uid() = driver_id
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  )
  WITH CHECK (
    auth.uid() = created_by
    OR auth.uid() = driver_id
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );

CREATE POLICY "Pre-order buyers can view linked freight loads"
  ON public.freight_loads
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.pre_orders
      WHERE public.pre_orders.id = freight_loads.pre_order_id
        AND public.pre_orders.user_id = auth.uid()
    )
  );

CREATE TRIGGER update_freight_loads_updated_at
  BEFORE UPDATE ON public.freight_loads
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
