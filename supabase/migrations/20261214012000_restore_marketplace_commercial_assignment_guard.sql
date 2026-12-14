-- Restore the marketplace commercial approval gate after the dispatch forward repair.
-- This migration is intentionally forward-only for environments that already applied
-- 20261214010617_enforce_approved_driver_dispatch_forward.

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
  v_has_approved_proposal boolean;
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

  IF NEW.created_by = NEW.driver_id THEN
    RAISE EXCEPTION 'The freight creator cannot assign themselves as the delivery driver'
      USING ERRCODE = '42501';
  END IF;

  -- Do not permit marketplace assignment until the proposal lifecycle is installed.
  -- This keeps older production schemas fail-closed during the staged migration rollout.
  IF v_is_marketplace
    AND (to_regclass('public.freight_load_proposals') IS NULL
      OR to_regclass('public.freight_load_proposal_events') IS NULL) THEN
    RAISE EXCEPTION 'Marketplace proposal approval workflow is not installed; assignment is blocked'
      USING ERRCODE = '55000';
  END IF;

  IF v_is_marketplace AND (
    NEW.driver_quote_status IS DISTINCT FROM 'approved'
    OR NEW.buyer_quote_approved IS DISTINCT FROM TRUE
    OR NEW.supplier_quote_approved IS DISTINCT FROM TRUE
    OR NEW.driver_offered_price IS NULL
    OR NEW.driver_offered_price <= 0
  ) THEN
    RAISE EXCEPTION 'Marketplace freight may only be assigned after buyer selection, supplier approval and a valid agreed freight price'
      USING ERRCODE = '42501';
  END IF;

  IF v_is_marketplace THEN
    -- Dynamic SQL avoids resolving the proposal relation before the explicit
    -- fail-closed schema check above has run on older production deployments.
    EXECUTE $proposal_check$
      SELECT EXISTS (
        SELECT 1 FROM public.freight_load_proposals AS approved_proposal
        WHERE approved_proposal.freight_load_id = $1
          AND approved_proposal.driver_id = $2
          AND approved_proposal.vehicle_id = $3
          AND approved_proposal.status = 'approved'
          AND approved_proposal.selected_at IS NOT NULL
          AND approved_proposal.supplier_responded_at IS NOT NULL
      )
    $proposal_check$
    INTO v_has_approved_proposal
    USING NEW.id, NEW.driver_id, NEW.vehicle_id;

    IF NOT v_has_approved_proposal THEN
      RAISE EXCEPTION 'Marketplace freight may only be assigned after buyer selection, supplier approval and a valid agreed freight price'
        USING ERRCODE = '42501';
    END IF;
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
