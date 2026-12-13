-- Competing freight proposals: proposal, commercial selection and logistics assignment
-- are separate transitions. No driver is assigned until the supplier approves
-- the buyer-selected proposal.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.freight_load_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  freight_load_id uuid NOT NULL REFERENCES public.freight_loads(id) ON DELETE RESTRICT,
  pre_order_id uuid NOT NULL REFERENCES public.pre_orders(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  driver_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  vehicle_id uuid REFERENCES public.driver_vehicles(id) ON DELETE RESTRICT,
  driver_display_name text NOT NULL,
  vehicle_display_name text NOT NULL,
  product_name text NOT NULL,
  weight_kg numeric(12,2) NOT NULL CHECK (weight_kg > 0),
  origin_label text NOT NULL,
  destination_label text NOT NULL,
  currency text NOT NULL DEFAULT 'Kz',
  price numeric(16,2) NOT NULL CHECK (price > 0 AND price <= 1000000000000),
  price_method text NOT NULL CHECK (price_method IN ('manual', 'suggested')),
  route_distance_km numeric(12,2) CHECK (route_distance_km IS NULL OR route_distance_km > 0),
  route_duration_minutes integer CHECK (route_duration_minutes IS NULL OR route_duration_minutes > 0),
  resolved_origin_lat double precision,
  resolved_origin_lng double precision,
  resolved_destination_lat double precision,
  resolved_destination_lng double precision,
  snapped_origin_lat double precision,
  snapped_origin_lng double precision,
  snapped_destination_lat double precision,
  snapped_destination_lng double precision,
  driver_commitment_confirmed_at timestamptz NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'selected', 'approved', 'rejected', 'superseded', 'withdrawn', 'legacy_assigned')),
  selected_at timestamptz,
  supplier_responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT freight_load_proposals_active_route_vehicle_check CHECK (
    status = 'legacy_assigned'
    OR (
      vehicle_id IS NOT NULL
      AND route_distance_km IS NOT NULL
      AND route_duration_minutes IS NOT NULL
      AND resolved_origin_lat IS NOT NULL
      AND resolved_origin_lng IS NOT NULL
      AND resolved_destination_lat IS NOT NULL
      AND resolved_destination_lng IS NOT NULL
      AND snapped_origin_lat IS NOT NULL
      AND snapped_origin_lng IS NOT NULL
      AND snapped_destination_lat IS NOT NULL
      AND snapped_destination_lng IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS freight_load_proposals_load_status_price_idx
  ON public.freight_load_proposals (freight_load_id, status, price, created_at);
CREATE INDEX IF NOT EXISTS freight_load_proposals_buyer_status_idx
  ON public.freight_load_proposals (buyer_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS freight_load_proposals_supplier_status_idx
  ON public.freight_load_proposals (supplier_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS freight_load_proposals_driver_status_idx
  ON public.freight_load_proposals (driver_id, status, created_at DESC);

-- A driver can have only one active proposal for a load. Revisions update the
-- same pending proposal and increment revision; rejected/superseded proposals
-- remain in the audit history and can be followed by a new proposal.
CREATE UNIQUE INDEX IF NOT EXISTS freight_load_proposals_one_active_driver_load_uidx
  ON public.freight_load_proposals (freight_load_id, driver_id)
  WHERE status IN ('pending', 'selected');

CREATE UNIQUE INDEX IF NOT EXISTS freight_load_proposals_one_selected_per_load_uidx
  ON public.freight_load_proposals (freight_load_id)
  WHERE status = 'selected';

CREATE UNIQUE INDEX IF NOT EXISTS freight_load_proposals_one_terminal_assignment_per_load_uidx
  ON public.freight_load_proposals (freight_load_id)
  WHERE status IN ('approved', 'legacy_assigned');

CREATE TABLE IF NOT EXISTS public.freight_load_proposal_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES public.freight_load_proposals(id) ON DELETE RESTRICT,
  freight_load_id uuid NOT NULL REFERENCES public.freight_loads(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN (
    'submitted', 'revised', 'selected', 'supplier_approved',
    'supplier_rejected', 'superseded', 'withdrawn', 'assigned', 'legacy_imported'
  )),
  revision integer NOT NULL CHECK (revision > 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS freight_load_proposal_events_proposal_created_idx
  ON public.freight_load_proposal_events (proposal_id, created_at, id);

CREATE OR REPLACE FUNCTION private.reject_freight_proposal_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Freight proposal audit events are append-only'
    USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION private.reject_freight_proposal_event_mutation()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_freight_proposal_events_append_only
  ON public.freight_load_proposal_events;
CREATE TRIGGER trg_freight_proposal_events_append_only
  BEFORE UPDATE OR DELETE ON public.freight_load_proposal_events
  FOR EACH ROW
  EXECUTE FUNCTION private.reject_freight_proposal_event_mutation();

-- Preserve freight work already assigned by the previous single-driver model,
-- including historical assignments without a vehicle or complete route snapshot.
-- Pending legacy assignments are explicitly marked as legacy_assigned rather
-- than falsely representing them as buyer/supplier-approved proposals.
WITH imported AS (
  INSERT INTO public.freight_load_proposals (
    freight_load_id, pre_order_id, buyer_id, supplier_id, driver_id, vehicle_id,
    driver_display_name, vehicle_display_name, product_name, weight_kg,
    origin_label, destination_label, currency, price, price_method,
    route_distance_km, route_duration_minutes,
    resolved_origin_lat, resolved_origin_lng, resolved_destination_lat, resolved_destination_lng,
    snapped_origin_lat, snapped_origin_lng,
    snapped_destination_lat, snapped_destination_lng,
    driver_commitment_confirmed_at, status, selected_at, supplier_responded_at
  )
  SELECT
    fl.id, fl.pre_order_id, buyer.id, supplier.id, fl.driver_id,
    CASE WHEN vehicle.id IS NOT NULL THEN vehicle.id ELSE NULL END,
    coalesce(nullif(btrim(driver.full_name), ''), 'Motorista'),
    coalesce(nullif(concat_ws(' ', vehicle.vehicle_type, vehicle.make, vehicle.model), ''), 'Veículo não registado'),
    fl.product_name, fl.weight_kg, fl.origin_label, fl.destination_label,
    coalesce(fl.currency, 'Kz'), fl.driver_offered_price,
    coalesce(fl.driver_price_method, 'manual'),
    CASE WHEN fl.route_distance_km > 0 THEN fl.route_distance_km ELSE NULL END,
    CASE WHEN fl.route_duration_minutes > 0 THEN fl.route_duration_minutes ELSE NULL END,
    fl.origin_lat, fl.origin_lng, fl.destination_lat, fl.destination_lng,
    fl.origin_lat, fl.origin_lng, fl.destination_lat, fl.destination_lng,
    coalesce(fl.driver_commitment_confirmed_at, fl.accepted_at, fl.created_at),
    CASE
      WHEN fl.driver_quote_status = 'approved'
        AND fl.buyer_quote_approved IS TRUE
        AND fl.supplier_quote_approved IS TRUE
        AND vehicle.id IS NOT NULL
        AND fl.route_distance_km > 0
        AND fl.route_duration_minutes > 0
        AND fl.accepted_at IS NOT NULL
        AND fl.origin_lat IS NOT NULL AND fl.origin_lng IS NOT NULL
        AND fl.destination_lat IS NOT NULL AND fl.destination_lng IS NOT NULL THEN 'approved'
      ELSE 'legacy_assigned'
    END,
    CASE WHEN fl.driver_quote_status = 'approved'
      AND fl.buyer_quote_approved IS TRUE
      AND fl.supplier_quote_approved IS TRUE
      AND vehicle.id IS NOT NULL
      AND fl.route_distance_km > 0
      AND fl.route_duration_minutes > 0
      AND fl.accepted_at IS NOT NULL
      AND fl.origin_lat IS NOT NULL AND fl.origin_lng IS NOT NULL
      AND fl.destination_lat IS NOT NULL AND fl.destination_lng IS NOT NULL THEN fl.accepted_at ELSE NULL END,
    CASE WHEN fl.driver_quote_status = 'approved'
      AND fl.buyer_quote_approved IS TRUE
      AND fl.supplier_quote_approved IS TRUE
      AND vehicle.id IS NOT NULL
      AND fl.route_distance_km > 0
      AND fl.route_duration_minutes > 0
      AND fl.accepted_at IS NOT NULL
      AND fl.origin_lat IS NOT NULL AND fl.origin_lng IS NOT NULL
      AND fl.destination_lat IS NOT NULL AND fl.destination_lng IS NOT NULL THEN fl.accepted_at ELSE NULL END
  FROM public.freight_loads AS fl
  JOIN public.pre_orders AS po ON po.id = fl.pre_order_id
  JOIN public.products AS product ON product.id = coalesce(fl.product_id, po.product_id)
  JOIN public.users AS buyer ON buyer.id = po.user_id
  JOIN public.users AS supplier ON supplier.id = product.user_id
  JOIN public.users AS driver ON driver.id = fl.driver_id
  LEFT JOIN public.driver_vehicles AS vehicle
    ON vehicle.id = fl.vehicle_id AND vehicle.driver_id = fl.driver_id
  WHERE fl.pre_order_id IS NOT NULL
    AND fl.driver_id IS NOT NULL
    AND fl.driver_offered_price > 0
    AND fl.weight_kg > 0
  ON CONFLICT DO NOTHING
  RETURNING id, freight_load_id, driver_id, revision, status
)
INSERT INTO public.freight_load_proposal_events (
  proposal_id, freight_load_id, actor_id, event_type, revision, metadata
)
SELECT imported.id, imported.freight_load_id, NULL, 'legacy_imported',
  imported.revision,
  jsonb_build_object('legacy_status', imported.status, 'assigned_driver_id', imported.driver_id)
FROM imported;

DO $realtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'freight_load_proposals'
    ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.freight_load_proposals';
  END IF;
END;
$realtime$;

ALTER TABLE public.freight_load_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.freight_load_proposal_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.can_view_freight_load_proposal(
  p_proposal_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.freight_load_proposals AS proposal
    WHERE proposal.id = p_proposal_id
      AND (
        proposal.buyer_id = (SELECT auth.uid())
        OR proposal.driver_id = (SELECT auth.uid())
        OR (
          proposal.supplier_id = (SELECT auth.uid())
          AND (
            proposal.status IN ('selected', 'approved', 'rejected', 'legacy_assigned')
            OR (proposal.status = 'superseded' AND proposal.supplier_responded_at IS NOT NULL)
          )
        )
        OR public.is_agrilink_admin()
      )
  );
$function$;

REVOKE ALL ON FUNCTION private.can_view_freight_load_proposal(uuid)
  FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_view_freight_load_proposal(uuid)
  TO authenticated;

DROP POLICY IF EXISTS "Marketplace participants view freight proposals"
  ON public.freight_load_proposals;
CREATE POLICY "Marketplace participants view freight proposals"
  ON public.freight_load_proposals
  FOR SELECT TO authenticated
  USING (
    (SELECT private.can_view_freight_load_proposal(id))
  );

REVOKE ALL ON public.freight_load_proposals FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.freight_load_proposals TO authenticated;

-- Proposal history is deliberately not exposed through the Data API. It is
-- written only by the controlled RPCs below.
REVOKE ALL ON public.freight_load_proposal_events FROM PUBLIC, anon, authenticated, service_role;

-- The previous trigger made supplier approval permanently true. It must not
-- participate in the new explicit buyer-selection/supplier-approval workflow.
DROP TRIGGER IF EXISTS trg_keep_supplier_freight_approval_nonblocking
  ON public.freight_loads;
DROP FUNCTION IF EXISTS public.keep_supplier_freight_approval_nonblocking();

-- The previous trigger and column default both auto-approved the supplier.
-- New/unassigned loads must start with supplier approval false; preserve all
-- existing assigned loads and their historical financial state.
ALTER TABLE public.freight_loads
  ALTER COLUMN supplier_quote_approved SET DEFAULT false;
UPDATE public.freight_loads
SET supplier_quote_approved = false
WHERE driver_id IS NULL;

-- Enforce the commercial approvals at the same database boundary as the
-- administrative driver/vehicle checks. No privileged alternate write path
-- may assign a driver before buyer selection and supplier approval.
CREATE OR REPLACE FUNCTION private.enforce_approved_driver_freight_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_assignment_changed boolean;
  v_is_marketplace boolean;
  v_user_type text;
  v_email_verified boolean;
  v_license public.driver_licenses%ROWTYPE;
  v_vehicle public.driver_vehicles%ROWTYPE;
  v_payment_status text;
BEGIN
  v_is_marketplace := NEW.pre_order_id IS NOT NULL;

  IF TG_OP = 'UPDATE' AND NEW.pre_order_id IS DISTINCT FROM OLD.pre_order_id
    AND (OLD.pre_order_id IS NOT NULL OR NEW.driver_id IS NOT NULL) THEN
    RAISE EXCEPTION 'A marketplace order link cannot be changed after it is established or after driver assignment'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.pre_order_id IS NOT NULL THEN
    v_is_marketplace := true;
  END IF;

  -- Reopening an unpaid marketplace load closes the previous assignment and
  -- clears stale approvals before another driver can submit a new proposal.
  IF TG_OP = 'UPDATE' AND OLD.driver_id IS NOT NULL AND NEW.driver_id IS NULL
    AND OLD.pre_order_id IS NOT NULL THEN
    IF NEW.status NOT IN ('available', 'open', 'agendado') THEN
      RAISE EXCEPTION 'A marketplace load can only be reopened before dispatch'
        USING ERRCODE = '42501';
    END IF;

    SELECT po.payment_status INTO v_payment_status
    FROM public.pre_orders AS po
    WHERE po.id = OLD.pre_order_id
    FOR SHARE;

    IF coalesce(v_payment_status, 'unpaid') <> 'unpaid' THEN
      RAISE EXCEPTION 'A marketplace load cannot be reassigned after payment has started'
        USING ERRCODE = '42501';
    END IF;

    WITH closed_assignments AS (
      UPDATE public.freight_load_proposals AS proposal
      SET status = 'superseded', updated_at = now()
      WHERE proposal.freight_load_id = OLD.id
        AND proposal.status IN ('approved', 'legacy_assigned')
      RETURNING proposal.id, proposal.freight_load_id, proposal.revision
    )
    INSERT INTO public.freight_load_proposal_events (
      proposal_id, freight_load_id, actor_id, event_type, revision, metadata
    )
    SELECT closed_assignments.id, closed_assignments.freight_load_id,
      coalesce(auth.uid(), OLD.driver_id), 'superseded', closed_assignments.revision,
      jsonb_build_object('reason', 'marketplace_load_reopened_after_driver_unassignment')
    FROM closed_assignments;

    NEW.vehicle_id := NULL;
    NEW.driver_quote_status := 'not_offered';
    NEW.buyer_quote_approved := false;
    NEW.supplier_quote_approved := false;
    NEW.driver_offered_price := NULL;
    NEW.driver_price_method := NULL;
    NEW.route_distance_km := NULL;
    NEW.route_duration_minutes := NULL;
    NEW.accepted_at := NULL;
    NEW.driver_commitment_confirmed_at := NULL;
  END IF;

  -- Unassignment has now been fully normalized. Rows without a driver must
  -- return before the assignment-only validation below, not before cleanup.
  IF NEW.driver_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_assignment_changed := TG_OP = 'INSERT'
    OR NEW.pre_order_id IS DISTINCT FROM OLD.pre_order_id
    OR NEW.driver_id IS DISTINCT FROM OLD.driver_id
    OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
    OR (NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted')
    OR NEW.driver_quote_status IS DISTINCT FROM OLD.driver_quote_status
    OR NEW.buyer_quote_approved IS DISTINCT FROM OLD.buyer_quote_approved
    OR NEW.supplier_quote_approved IS DISTINCT FROM OLD.supplier_quote_approved
    OR NEW.driver_offered_price IS DISTINCT FROM OLD.driver_offered_price;

  IF NOT v_assignment_changed THEN
    RETURN NEW;
  END IF;

  IF v_is_marketplace AND (
    NEW.driver_quote_status IS DISTINCT FROM 'approved'
    OR NEW.buyer_quote_approved IS DISTINCT FROM TRUE
    OR NEW.supplier_quote_approved IS DISTINCT FROM TRUE
    OR NEW.driver_offered_price IS NULL
    OR NEW.driver_offered_price <= 0
    OR NOT EXISTS (
      SELECT 1 FROM public.freight_load_proposals AS approved_proposal
      WHERE approved_proposal.freight_load_id = NEW.id
        AND approved_proposal.driver_id = NEW.driver_id
        AND approved_proposal.vehicle_id = NEW.vehicle_id
        AND approved_proposal.status = 'approved'
        AND approved_proposal.selected_at IS NOT NULL
        AND approved_proposal.supplier_responded_at IS NOT NULL
    )
  ) THEN
    RAISE EXCEPTION 'Marketplace freight may only be assigned after buyer selection, supplier approval and a valid agreed freight price'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.vehicle_id IS NULL THEN
    RAISE EXCEPTION 'A registered, approved vehicle is required for freight assignment'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.user_type::text, u.email_verified
    INTO v_user_type, v_email_verified
  FROM public.users AS u
  WHERE u.id = NEW.driver_id
  FOR SHARE;

  IF v_user_type IS DISTINCT FROM 'motorista'
    OR v_email_verified IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Only an email-verified driver can be assigned to freight'
      USING ERRCODE = '42501';
  END IF;

  SELECT dl.* INTO v_license
  FROM public.driver_licenses AS dl
  WHERE dl.driver_id = NEW.driver_id
  FOR SHARE;

  IF NOT FOUND
    OR v_license.verification_status IS DISTINCT FROM 'approved'
    OR v_license.issued_at > current_date
    OR v_license.expires_at < current_date THEN
    RAISE EXCEPTION 'A valid, administratively approved driving licence is required'
      USING ERRCODE = '42501';
  END IF;

  SELECT dv.* INTO v_vehicle
  FROM public.driver_vehicles AS dv
  WHERE dv.id = NEW.vehicle_id
    AND dv.driver_id = NEW.driver_id
    AND dv.is_active IS TRUE
  FOR SHARE;

  IF NOT FOUND
    OR v_vehicle.verification_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'The selected vehicle must be active and administratively approved'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.weight_kg IS NULL OR NEW.weight_kg <= 0
    OR v_vehicle.capacity_kg < NEW.weight_kg THEN
    RAISE EXCEPTION 'The approved vehicle capacity is insufficient for this freight load'
      USING ERRCODE = '22023';
  END IF;

  IF v_vehicle.brakes_ok IS DISTINCT FROM TRUE
    OR v_vehicle.tires_ok IS DISTINCT FROM TRUE
    OR v_vehicle.lights_ok IS DISTINCT FROM TRUE
    OR v_vehicle.body_condition = 'needs_attention' THEN
    RAISE EXCEPTION 'The selected vehicle does not meet minimum safety requirements'
      USING ERRCODE = '22023';
  END IF;

  IF v_vehicle.maintenance_valid_until IS NULL
    OR v_vehicle.maintenance_valid_until < current_date
    OR v_vehicle.inspection_valid_until IS NULL
    OR v_vehicle.inspection_valid_until < current_date
    OR v_vehicle.insurance_valid_until IS NULL
    OR v_vehicle.insurance_valid_until < current_date THEN
    RAISE EXCEPTION 'Vehicle maintenance, inspection and insurance must be valid'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_approved_driver_freight_assignment
  ON public.freight_loads;
CREATE TRIGGER trg_enforce_approved_driver_freight_assignment
  BEFORE INSERT OR UPDATE OF
    pre_order_id, driver_id, vehicle_id, status, driver_quote_status,
    buyer_quote_approved, supplier_quote_approved, driver_offered_price
  ON public.freight_loads
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_approved_driver_freight_assignment();

-- Remove all historical single-driver RPC overloads. The new proposal API
-- is the only supported way to quote, select and assign a freight load.
DROP FUNCTION IF EXISTS public.submit_freight_quote(uuid, text, numeric, numeric, integer);
DROP FUNCTION IF EXISTS public.submit_freight_quote(
  uuid, text, numeric, numeric, integer, uuid,
  double precision, double precision, double precision, double precision
);
DROP FUNCTION IF EXISTS public.accept_freight_load(uuid);
DROP FUNCTION IF EXISTS public.accept_freight_load(uuid, uuid);

-- Remove the old load-level response RPC. All new responses must target a
-- specific proposal, not a freight_load row that already implies assignment.
DROP FUNCTION IF EXISTS public.respond_to_freight_quote(uuid, boolean);

DROP FUNCTION IF EXISTS public.submit_freight_quote(
  uuid, text, numeric, numeric, integer,
  double precision, double precision, double precision, double precision,
  uuid, double precision, double precision, double precision, double precision, boolean
);

-- Remove the immediately previous signature too; leaving it callable would
-- preserve the old single-driver assignment path as a bypass.
DROP FUNCTION IF EXISTS public.submit_freight_quote(
  uuid, text, numeric, numeric, integer, uuid,
  double precision, double precision, double precision, double precision, boolean
);

CREATE FUNCTION public.submit_freight_quote(
  p_freight_load_id uuid,
  p_price_method text,
  p_manual_price numeric,
  p_route_distance_km numeric,
  p_route_duration_minutes integer,
  p_resolved_origin_lat double precision,
  p_resolved_origin_lng double precision,
  p_resolved_destination_lat double precision,
  p_resolved_destination_lng double precision,
  p_vehicle_id uuid,
  p_snapped_origin_lat double precision,
  p_snapped_origin_lng double precision,
  p_snapped_destination_lat double precision,
  p_snapped_destination_lng double precision,
  p_driver_commitment_confirmed boolean
)
RETURNS TABLE(
  id uuid,
  freight_load_id uuid,
  driver_id uuid,
  driver_offered_price numeric,
  status text,
  revision integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_user_type text;
  v_email_verified boolean;
  v_vehicle public.driver_vehicles%ROWTYPE;
  v_license public.driver_licenses%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
  v_base_fare numeric;
  v_rate_per_km numeric;
  v_rate_per_100kg numeric;
  v_category_multipliers jsonb;
  v_product_category text;
  v_category_multiplier numeric;
  v_price numeric;
  v_minimum_distance_km double precision;
  v_origin_snap_distance_km double precision;
  v_destination_snap_distance_km double precision;
  v_snap_haversine double precision;
  v_latitude_delta double precision;
  v_longitude_delta double precision;
  v_haversine double precision;
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_driver_name text;
  v_vehicle_name text;
  v_changed boolean := false;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_driver_commitment_confirmed IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Confirma a tua disponibilidade e os compromissos de entrega antes de propor o frete'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.user_type::text, u.email_verified, u.full_name
    INTO v_user_type, v_email_verified, v_driver_name
  FROM public.users AS u
  WHERE u.id = v_actor_id
  FOR SHARE;

  IF v_user_type IS DISTINCT FROM 'motorista' OR v_email_verified IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Apenas um motorista com e-mail verificado pode propor um transporte'
      USING ERRCODE = '42501';
  END IF;

  SELECT dl.* INTO v_license
  FROM public.driver_licenses AS dl
  WHERE dl.driver_id = v_actor_id
  FOR SHARE;

  IF NOT FOUND
    OR v_license.verification_status IS DISTINCT FROM 'approved'
    OR v_license.issued_at > current_date
    OR v_license.expires_at < current_date THEN
    RAISE EXCEPTION 'A carta de condução deve estar aprovada e válida'
      USING ERRCODE = '42501';
  END IF;

  SELECT dv.* INTO v_vehicle
  FROM public.driver_vehicles AS dv
  WHERE dv.id = p_vehicle_id
    AND dv.driver_id = v_actor_id
    AND dv.is_active IS TRUE
    AND dv.verification_status = 'approved'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selecciona um veículo activo e aprovado pela administração'
      USING ERRCODE = '42501';
  END IF;

  IF v_vehicle.capacity_kg < 1
    OR NOT v_vehicle.brakes_ok
    OR NOT v_vehicle.tires_ok
    OR NOT v_vehicle.lights_ok
    OR v_vehicle.body_condition = 'needs_attention' THEN
    RAISE EXCEPTION 'O veículo não cumpre os requisitos mínimos de capacidade e segurança'
      USING ERRCODE = '22023';
  END IF;

  IF v_vehicle.maintenance_valid_until IS NULL
    OR v_vehicle.maintenance_valid_until < current_date
    OR v_vehicle.inspection_valid_until IS NULL
    OR v_vehicle.inspection_valid_until < current_date
    OR v_vehicle.insurance_valid_until IS NULL
    OR v_vehicle.insurance_valid_until < current_date THEN
    RAISE EXCEPTION 'A manutenção, inspecção e seguro do veículo têm de estar válidos'
      USING ERRCODE = '22023';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads AS fl
  WHERE fl.id = p_freight_load_id
  FOR UPDATE;

  IF NOT FOUND OR v_load.pre_order_id IS NULL THEN
    RAISE EXCEPTION 'Carga de pré-compra não encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF v_load.status NOT IN ('available', 'open', 'agendado')
    OR v_load.driver_id IS NOT NULL
    OR v_load.created_by = v_actor_id
    OR v_load.buyer_id = v_actor_id
    OR v_load.supplier_id = v_actor_id THEN
    RAISE EXCEPTION 'Esta carga já não está disponível para propostas'
      USING ERRCODE = '40001';
  END IF;
  IF v_load.weight_kg <= 0 OR v_load.weight_kg > v_vehicle.capacity_kg THEN
    RAISE EXCEPTION 'A capacidade do veículo é insuficiente para esta carga'
      USING ERRCODE = '22023';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' THEN
    RAISE EXCEPTION 'A pré-compra não está disponível para negociação de transporte'
      USING ERRCODE = '40001';
  END IF;
  IF v_load.buyer_id IS NULL OR v_load.supplier_id IS NULL THEN
    RAISE EXCEPTION 'Os participantes da pré-compra não estão definidos'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_route_distance_km IS NULL OR p_route_distance_km <= 0 OR p_route_distance_km > 100000
    OR p_route_duration_minutes IS NULL OR p_route_duration_minutes <= 0 THEN
    RAISE EXCEPTION 'É necessário calcular uma rota rodoviária válida antes de propor um preço'
      USING ERRCODE = '22023';
  END IF;
  IF (v_load.origin_lat IS NULL) <> (v_load.origin_lng IS NULL)
    OR (v_load.destination_lat IS NULL) <> (v_load.destination_lng IS NULL) THEN
    RAISE EXCEPTION 'A carga contém coordenadas GPS incompletas; corrige a origem ou o destino antes de propor o frete'
      USING ERRCODE = '22023';
  END IF;

  IF p_resolved_origin_lat IS NULL OR p_resolved_origin_lng IS NULL
    OR p_resolved_destination_lat IS NULL OR p_resolved_destination_lng IS NULL
    OR p_resolved_origin_lat NOT BETWEEN -18.5 AND -4.2
    OR p_resolved_destination_lat NOT BETWEEN -18.5 AND -4.2
    OR p_resolved_origin_lng NOT BETWEEN 11.4 AND 24.2
    OR p_resolved_destination_lng NOT BETWEEN 11.4 AND 24.2
    OR p_snapped_origin_lat IS NULL OR p_snapped_origin_lng IS NULL
    OR p_snapped_destination_lat IS NULL OR p_snapped_destination_lng IS NULL
    OR p_snapped_origin_lat NOT BETWEEN -18.5 AND -4.2
    OR p_snapped_destination_lat NOT BETWEEN -18.5 AND -4.2
    OR p_snapped_origin_lng NOT BETWEEN 11.4 AND 24.2
    OR p_snapped_destination_lng NOT BETWEEN 11.4 AND 24.2 THEN
    RAISE EXCEPTION 'O serviço de rotas devolveu coordenadas GPS inválidas'
      USING ERRCODE = '22023';
  END IF;

  -- If the order already has precise GPS coordinates, a driver cannot move
  -- either endpoint while quoting. Geocoding is only used when the order lacks
  -- coordinates; the resolved points are stored on the proposal, not shared.
  IF v_load.origin_lat IS NOT NULL AND v_load.origin_lng IS NOT NULL THEN
    v_latitude_delta := radians(p_resolved_origin_lat - v_load.origin_lat);
    v_longitude_delta := radians(p_resolved_origin_lng - v_load.origin_lng);
    v_snap_haversine := power(sin(v_latitude_delta / 2), 2)
      + cos(radians(v_load.origin_lat)) * cos(radians(p_resolved_origin_lat))
      * power(sin(v_longitude_delta / 2), 2);
    IF 2 * 6371 * asin(least(1, sqrt(v_snap_haversine))) > 0.5 THEN
      RAISE EXCEPTION 'A origem proposta diverge da localização registada na encomenda'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_load.destination_lat IS NOT NULL AND v_load.destination_lng IS NOT NULL THEN
    v_latitude_delta := radians(p_resolved_destination_lat - v_load.destination_lat);
    v_longitude_delta := radians(p_resolved_destination_lng - v_load.destination_lng);
    v_snap_haversine := power(sin(v_latitude_delta / 2), 2)
      + cos(radians(v_load.destination_lat)) * cos(radians(p_resolved_destination_lat))
      * power(sin(v_longitude_delta / 2), 2);
    IF 2 * 6371 * asin(least(1, sqrt(v_snap_haversine))) > 0.5 THEN
      RAISE EXCEPTION 'O destino proposto diverge da localização registada na encomenda'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_latitude_delta := radians(p_snapped_origin_lat - p_resolved_origin_lat);
  v_longitude_delta := radians(p_snapped_origin_lng - p_resolved_origin_lng);
  v_snap_haversine := power(sin(v_latitude_delta / 2), 2)
    + cos(radians(p_resolved_origin_lat)) * cos(radians(p_snapped_origin_lat))
    * power(sin(v_longitude_delta / 2), 2);
  v_origin_snap_distance_km := 2 * 6371 * asin(least(1, sqrt(v_snap_haversine)));

  v_latitude_delta := radians(p_snapped_destination_lat - p_resolved_destination_lat);
  v_longitude_delta := radians(p_snapped_destination_lng - p_resolved_destination_lng);
  v_snap_haversine := power(sin(v_latitude_delta / 2), 2)
    + cos(radians(p_resolved_destination_lat)) * cos(radians(p_snapped_destination_lat))
    * power(sin(v_longitude_delta / 2), 2);
  v_destination_snap_distance_km := 2 * 6371 * asin(least(1, sqrt(v_snap_haversine)));

  IF v_origin_snap_distance_km > 25 OR v_destination_snap_distance_km > 25 THEN
    RAISE EXCEPTION 'A estrada está demasiado distante de um dos pontos GPS'
      USING ERRCODE = '22023';
  END IF;

  v_latitude_delta := radians(p_snapped_destination_lat - p_snapped_origin_lat);
  v_longitude_delta := radians(p_snapped_destination_lng - p_snapped_origin_lng);
  v_haversine := power(sin(v_latitude_delta / 2), 2)
    + cos(radians(p_snapped_origin_lat)) * cos(radians(p_snapped_destination_lat))
    * power(sin(v_longitude_delta / 2), 2);
  v_minimum_distance_km := 2 * 6371 * asin(least(1, sqrt(v_haversine)));

  IF p_route_distance_km < v_minimum_distance_km * 0.95
    OR p_route_distance_km > greatest(v_minimum_distance_km * 10, v_minimum_distance_km + 50) THEN
    RAISE EXCEPTION 'A distância rodoviária calculada é inconsistente com os pontos GPS'
      USING ERRCODE = '22023';
  END IF;

  IF p_price_method = 'manual' THEN
    IF p_manual_price IS NULL OR p_manual_price < 0.01 OR p_manual_price > 1000000000000
      OR p_manual_price::text IN ('NaN', 'Infinity', '-Infinity') THEN
      RAISE EXCEPTION 'Introduz um preço de transporte válido'
        USING ERRCODE = '22023';
    END IF;
    v_price := round(p_manual_price, 2);
  ELSIF p_price_method = 'suggested' THEN
    SELECT settings.base_fare_kz, settings.rate_per_km_kz,
      settings.rate_per_100kg_kz, settings.category_multipliers
    INTO v_base_fare, v_rate_per_km, v_rate_per_100kg, v_category_multipliers
    FROM public.freight_pricing_settings AS settings
    WHERE settings.id = true;

    IF v_base_fare IS NULL OR v_rate_per_km IS NULL OR v_rate_per_100kg IS NULL THEN
      RAISE EXCEPTION 'A configuração de preços de transporte da AgriLink está incompleta'
        USING ERRCODE = '22023';
    END IF;

    SELECT lower(btrim(product.category)) INTO v_product_category
    FROM public.products AS product
    WHERE product.id = v_load.product_id;

    v_category_multiplier := coalesce(
      (v_category_multipliers ->> coalesce(v_product_category, ''))::numeric, 1
    );
    v_price := round((
      v_base_fare + (p_route_distance_km * v_rate_per_km)
      + ((v_load.weight_kg / 100) * v_rate_per_100kg)
    ) * v_category_multiplier, 2);

    IF v_price <= 0 OR v_price > 1000000000000 THEN
      RAISE EXCEPTION 'O preço sugerido de transporte é inválido'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'Selecciona preço manual ou sugerido'
      USING ERRCODE = '22023';
  END IF;

  v_vehicle_name := concat_ws(' ', v_vehicle.vehicle_type, v_vehicle.make, v_vehicle.model);

  IF EXISTS (
    SELECT 1 FROM public.freight_load_proposals AS selected_proposal
    WHERE selected_proposal.freight_load_id = v_load.id
      AND selected_proposal.driver_id = v_actor_id
      AND selected_proposal.status = 'selected'
  ) THEN
    RAISE EXCEPTION 'A tua proposta já foi seleccionada. Aguarda a decisão do fornecedor.'
      USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals AS proposal
  WHERE proposal.freight_load_id = v_load.id
    AND proposal.driver_id = v_actor_id
    AND proposal.status = 'pending'
  FOR UPDATE;

  IF FOUND THEN
    IF ROW(
      v_proposal.vehicle_id, v_proposal.price, v_proposal.price_method,
      v_proposal.route_distance_km, v_proposal.route_duration_minutes,
      v_proposal.resolved_origin_lat, v_proposal.resolved_origin_lng,
      v_proposal.resolved_destination_lat, v_proposal.resolved_destination_lng,
      v_proposal.snapped_origin_lat, v_proposal.snapped_origin_lng,
      v_proposal.snapped_destination_lat, v_proposal.snapped_destination_lng
    ) IS DISTINCT FROM ROW(
      v_vehicle.id, v_price, p_price_method, p_route_distance_km,
      p_route_duration_minutes, p_resolved_origin_lat, p_resolved_origin_lng,
      p_resolved_destination_lat, p_resolved_destination_lng,
      p_snapped_origin_lat, p_snapped_origin_lng,
      p_snapped_destination_lat, p_snapped_destination_lng
    ) THEN
      UPDATE public.freight_load_proposals AS proposal
      SET vehicle_id = v_vehicle.id,
        vehicle_display_name = v_vehicle_name,
        price = v_price,
        price_method = p_price_method,
        route_distance_km = p_route_distance_km,
        route_duration_minutes = p_route_duration_minutes,
        resolved_origin_lat = p_resolved_origin_lat,
        resolved_origin_lng = p_resolved_origin_lng,
        resolved_destination_lat = p_resolved_destination_lat,
        resolved_destination_lng = p_resolved_destination_lng,
        snapped_origin_lat = p_snapped_origin_lat,
        snapped_origin_lng = p_snapped_origin_lng,
        snapped_destination_lat = p_snapped_destination_lat,
        snapped_destination_lng = p_snapped_destination_lng,
        driver_commitment_confirmed_at = now(),
        revision = proposal.revision + 1,
        updated_at = now()
      WHERE proposal.id = v_proposal.id
      RETURNING proposal.* INTO v_proposal;

      v_changed := true;
      INSERT INTO public.freight_load_proposal_events (
        proposal_id, freight_load_id, actor_id, event_type, revision, metadata
      ) VALUES (
        v_proposal.id, v_load.id, v_actor_id, 'revised', v_proposal.revision,
        jsonb_build_object('price', v_price, 'vehicle_id', v_vehicle.id)
      );
    END IF;
  ELSE
    INSERT INTO public.freight_load_proposals (
      freight_load_id, pre_order_id, buyer_id, supplier_id, driver_id, vehicle_id,
      driver_display_name, vehicle_display_name, product_name, weight_kg,
      origin_label, destination_label, currency, price, price_method,
      route_distance_km, route_duration_minutes,
      resolved_origin_lat, resolved_origin_lng, resolved_destination_lat, resolved_destination_lng,
      snapped_origin_lat, snapped_origin_lng,
      snapped_destination_lat, snapped_destination_lng,
      driver_commitment_confirmed_at
    ) VALUES (
      v_load.id, v_load.pre_order_id, v_load.buyer_id, v_load.supplier_id,
      v_actor_id, v_vehicle.id, coalesce(nullif(btrim(v_driver_name), ''), 'Motorista'),
      v_vehicle_name, v_load.product_name, v_load.weight_kg,
      v_load.origin_label, v_load.destination_label, coalesce(v_load.currency, 'Kz'),
      v_price, p_price_method, p_route_distance_km, p_route_duration_minutes,
      p_resolved_origin_lat, p_resolved_origin_lng, p_resolved_destination_lat, p_resolved_destination_lng,
      p_snapped_origin_lat, p_snapped_origin_lng,
      p_snapped_destination_lat, p_snapped_destination_lng, now()
    )
    RETURNING * INTO v_proposal;
    v_changed := true;

    INSERT INTO public.freight_load_proposal_events (
      proposal_id, freight_load_id, actor_id, event_type, revision, metadata
    ) VALUES (
      v_proposal.id, v_load.id, v_actor_id, 'submitted', v_proposal.revision,
      jsonb_build_object('price', v_price, 'vehicle_id', v_vehicle.id)
    );
  END IF;

  IF v_changed THEN
    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES (
      v_load.buyer_id, 'freight_quote',
      'Nova proposta de transporte recebida',
      format('Um motorista apresentou uma proposta de %s %s para transportar %s kg. Compara as propostas e selecciona a melhor opção.',
        to_char(v_proposal.price, 'FM999G999G999G990D00'), coalesce(v_load.currency, 'Kz'),
        to_char(v_load.weight_kg, 'FM999G999G999G990D00')),
      jsonb_build_object('pre_order_id', v_load.pre_order_id, 'freight_load_id', v_load.id,
        'freight_proposal_id', v_proposal.id, 'path', '/perfil?tab=orders')
    );
  END IF;

  RETURN QUERY SELECT v_proposal.id, v_proposal.freight_load_id,
    v_proposal.driver_id, v_proposal.price, v_proposal.status, v_proposal.revision;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_freight_quote(
  uuid, text, numeric, numeric, integer,
  double precision, double precision, double precision, double precision,
  uuid, double precision, double precision, double precision, double precision, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_freight_quote(
  uuid, text, numeric, numeric, integer,
  double precision, double precision, double precision, double precision,
  uuid, double precision, double precision, double precision, double precision, boolean
) TO authenticated;

CREATE OR REPLACE FUNCTION public.select_freight_proposal(p_proposal_id uuid)
RETURNS TABLE(id uuid, freight_load_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR p_proposal_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads AS fl
  JOIN public.freight_load_proposals AS proposal
    ON proposal.freight_load_id = fl.id
  WHERE proposal.id = p_proposal_id
  FOR UPDATE OF fl;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Freight proposal not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor_id IS DISTINCT FROM v_load.buyer_id THEN
    RAISE EXCEPTION 'Only the buyer may select a freight proposal' USING ERRCODE = '42501';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid'
    OR v_load.status NOT IN ('available', 'open', 'agendado')
    OR v_load.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'This order is no longer open for freight selection' USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals AS proposal
  WHERE proposal.id = p_proposal_id
    AND proposal.freight_load_id = v_load.id
  FOR UPDATE;
  IF NOT FOUND OR v_proposal.status NOT IN ('pending', 'selected') THEN
    RAISE EXCEPTION 'This proposal is no longer available for selection' USING ERRCODE = '40001';
  END IF;
  IF v_proposal.status = 'selected' THEN
    RETURN QUERY SELECT v_proposal.id, v_proposal.freight_load_id, v_proposal.status;
    RETURN;
  END IF;

  WITH superseded AS (
    UPDATE public.freight_load_proposals AS proposal
    SET status = 'superseded', updated_at = now()
    WHERE proposal.freight_load_id = v_load.id
      AND proposal.status = 'selected'
      AND proposal.id <> v_proposal.id
    RETURNING proposal.id, proposal.freight_load_id, proposal.revision
  )
  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  )
  SELECT superseded.id, superseded.freight_load_id, v_actor_id, 'superseded',
    superseded.revision, jsonb_build_object('reason', 'buyer_selected_another_proposal')
  FROM superseded;

  UPDATE public.freight_load_proposals AS proposal
  SET status = 'selected', selected_at = now(), updated_at = now()
  WHERE proposal.id = v_proposal.id
  RETURNING proposal.* INTO v_proposal;

  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  ) VALUES (
    v_proposal.id, v_load.id, v_actor_id, 'selected', v_proposal.revision,
    jsonb_build_object('price', v_proposal.price)
  );

  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (v_proposal.supplier_id, 'freight_quote',
      'Proposta de transporte seleccionada pelo comprador',
      format('O comprador seleccionou a proposta de %s %s. Confirma ou recusa a atribuição no teu perfil.',
        to_char(v_proposal.price, 'FM999G999G999G990D00'), v_proposal.currency),
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/perfil?tab=orders')),
    (v_proposal.driver_id, 'freight_quote_update',
      'A tua proposta foi seleccionada',
      'O comprador seleccionou a tua proposta. A atribuição só fica concluída depois da aprovação do fornecedor.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/cargas'));

  RETURN QUERY SELECT v_proposal.id, v_proposal.freight_load_id, v_proposal.status;
END;
$function$;

REVOKE ALL ON FUNCTION public.select_freight_proposal(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.select_freight_proposal(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_to_freight_proposal(
  p_proposal_id uuid,
  p_approved boolean
)
RETURNS TABLE(id uuid, freight_load_id uuid, driver_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR p_proposal_id IS NULL OR p_approved IS NULL THEN
    RAISE EXCEPTION 'Invalid freight proposal response' USING ERRCODE = '42501';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads AS fl
  JOIN public.freight_load_proposals AS proposal
    ON proposal.freight_load_id = fl.id
  WHERE proposal.id = p_proposal_id
  FOR UPDATE OF fl;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Freight proposal not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor_id IS DISTINCT FROM v_load.supplier_id THEN
    RAISE EXCEPTION 'Only the supplier may approve the selected freight proposal'
      USING ERRCODE = '42501';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' THEN
    RAISE EXCEPTION 'The order is no longer eligible for freight assignment'
      USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals AS proposal
  WHERE proposal.id = p_proposal_id
    AND proposal.freight_load_id = v_load.id
  FOR UPDATE;
  IF NOT FOUND OR v_proposal.status IS DISTINCT FROM 'selected' THEN
    RAISE EXCEPTION 'Only the buyer-selected proposal can be approved'
      USING ERRCODE = '40001';
  END IF;

  IF NOT p_approved THEN
    UPDATE public.freight_load_proposals AS proposal
    SET status = 'rejected', supplier_responded_at = now(), updated_at = now()
    WHERE proposal.id = v_proposal.id
    RETURNING proposal.* INTO v_proposal;

    INSERT INTO public.freight_load_proposal_events (
      proposal_id, freight_load_id, actor_id, event_type, revision, metadata
    ) VALUES (
      v_proposal.id, v_load.id, v_actor_id, 'supplier_rejected', v_proposal.revision, '{}'::jsonb
    );

    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES
      (v_proposal.buyer_id, 'freight_quote_update',
        'O fornecedor recusou a proposta seleccionada',
        'O fornecedor recusou esta atribuição. Podes seleccionar outra proposta disponível.',
        jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
          'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
          'path', '/perfil?tab=orders')),
      (v_proposal.driver_id, 'freight_quote_update',
        'A proposta não foi aprovada pelo fornecedor',
        'O fornecedor recusou a atribuição. A carga voltou a ficar disponível para selecção de outra proposta.',
        jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
          'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
          'path', '/cargas'));

    RETURN QUERY SELECT v_proposal.id, v_load.id, v_proposal.driver_id, v_proposal.status;
    RETURN;
  END IF;

  IF v_load.status NOT IN ('available', 'open', 'agendado') OR v_load.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'The freight load has already been assigned' USING ERRCODE = '40001';
  END IF;

  UPDATE public.freight_load_proposals AS proposal
  SET status = 'approved', supplier_responded_at = now(), updated_at = now()
  WHERE proposal.id = v_proposal.id
  RETURNING proposal.* INTO v_proposal;

  -- This is the first point at which the driver and vehicle are assigned.
  -- The existing database trigger independently revalidates the approved
  -- licence, approved vehicle, safety, capacity and current documents.
  UPDATE public.freight_loads AS fl
  SET driver_id = v_proposal.driver_id,
    vehicle_id = v_proposal.vehicle_id,
    status = 'accepted',
    accepted_at = now(),
    driver_offered_price = v_proposal.price,
    driver_price_method = v_proposal.price_method,
    driver_quote_status = 'approved',
    buyer_quote_approved = true,
    supplier_quote_approved = true,
    route_distance_km = v_proposal.route_distance_km,
    route_duration_minutes = v_proposal.route_duration_minutes,
    origin_lat = coalesce(fl.origin_lat, v_proposal.resolved_origin_lat),
    origin_lng = coalesce(fl.origin_lng, v_proposal.resolved_origin_lng),
    destination_lat = coalesce(fl.destination_lat, v_proposal.resolved_destination_lat),
    destination_lng = coalesce(fl.destination_lng, v_proposal.resolved_destination_lng),
    driver_commitment_confirmed_at = v_proposal.driver_commitment_confirmed_at,
    updated_at = now()
  WHERE fl.id = v_load.id
  RETURNING fl.* INTO v_load;

  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  ) VALUES
    (v_proposal.id, v_load.id, v_actor_id, 'supplier_approved', v_proposal.revision,
      jsonb_build_object('price', v_proposal.price)),
    (v_proposal.id, v_load.id, v_actor_id, 'assigned', v_proposal.revision,
      jsonb_build_object('driver_id', v_proposal.driver_id, 'vehicle_id', v_proposal.vehicle_id));

  -- Once a driver is assigned, all competing proposals are closed and kept in
  -- the audit history; they must not remain selectable in the buyer's UI.
  WITH closed_proposals AS (
    UPDATE public.freight_load_proposals AS proposal
    SET status = 'superseded', updated_at = now()
    WHERE proposal.freight_load_id = v_load.id
      AND proposal.id <> v_proposal.id
      AND proposal.status IN ('pending', 'selected')
    RETURNING proposal.id, proposal.freight_load_id, proposal.revision
  )
  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  )
  SELECT closed_proposals.id, closed_proposals.freight_load_id, v_actor_id,
    'superseded', closed_proposals.revision,
    jsonb_build_object('reason', 'another_driver_was_assigned')
  FROM closed_proposals;

  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (v_proposal.buyer_id, 'freight_quote_approved',
      'Acordo de transporte fechado',
      'O comprador seleccionou e o fornecedor aprovou a proposta. O motorista e o veículo foram atribuídos. A confirmação financeira continua a ser independente.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/pagamento/' || v_proposal.pre_order_id::text)),
    (v_proposal.driver_id, 'freight_quote_approved',
      'Proposta aprovada e carga atribuída',
      'O fornecedor aprovou a proposta. A carga foi atribuída ao teu veículo. Aguarda as condições de pagamento antes de iniciar a viagem.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/cargas'));

  RETURN QUERY SELECT v_proposal.id, v_load.id, v_proposal.driver_id, v_proposal.status;
END;
$function$;

REVOKE ALL ON FUNCTION public.respond_to_freight_proposal(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_freight_proposal(uuid, boolean) TO authenticated;

-- One RPC serves buyer, supplier and driver views without requiring the new
-- table to be added to the project's exposed Data API tables allow-list.
CREATE OR REPLACE FUNCTION public.get_my_freight_proposals()
RETURNS TABLE(
  id uuid,
  freight_load_id uuid,
  pre_order_id uuid,
  buyer_id uuid,
  supplier_id uuid,
  driver_id uuid,
  vehicle_id uuid,
  driver_display_name text,
  vehicle_display_name text,
  product_name text,
  weight_kg numeric,
  origin_label text,
  destination_label text,
  currency text,
  price numeric,
  price_method text,
  route_distance_km numeric,
  route_duration_minutes integer,
  resolved_origin_lat double precision,
  resolved_origin_lng double precision,
  resolved_destination_lat double precision,
  resolved_destination_lng double precision,
  snapped_origin_lat double precision,
  snapped_origin_lng double precision,
  snapped_destination_lat double precision,
  snapped_destination_lng double precision,
  driver_commitment_confirmed_at timestamptz,
  revision integer,
  status text,
  selected_at timestamptz,
  supplier_responded_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT proposal.*
  FROM public.freight_load_proposals AS proposal
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND (
      proposal.buyer_id = (SELECT auth.uid())
      OR proposal.driver_id = (SELECT auth.uid())
      OR (
        proposal.supplier_id = (SELECT auth.uid())
        AND (
          proposal.status IN ('selected', 'approved', 'rejected', 'legacy_assigned')
          OR (proposal.status = 'superseded' AND proposal.supplier_responded_at IS NOT NULL)
        )
      )
      OR public.is_agrilink_admin()
    )
  ORDER BY proposal.created_at DESC, proposal.id;
$function$;

REVOKE ALL ON FUNCTION public.get_my_freight_proposals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_freight_proposals() TO authenticated;

COMMENT ON TABLE public.freight_load_proposals IS
  'Independent competing driver offers. A proposal does not reserve or assign a freight load until buyer selection and supplier approval.';
COMMENT ON TABLE public.freight_load_proposal_events IS
  'Append-only audit events for driver freight proposals, buyer selection, supplier decision and final logistics assignment.';

COMMIT;
