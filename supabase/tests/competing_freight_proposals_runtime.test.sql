-- Runtime workflow test for multiple competing freight proposals.
-- All fixtures are synthetic and the transaction is rolled back.

BEGIN;

DO $runtime$
DECLARE
  v_buyer uuid := '00000000-0000-4000-8000-000000000101';
  v_supplier uuid := '00000000-0000-4000-8000-000000000102';
  v_driver_one uuid := '00000000-0000-4000-8000-000000000103';
  v_driver_two uuid := '00000000-0000-4000-8000-000000000104';
  v_product uuid := '00000000-0000-4000-8000-000000000201';
  v_pre_order uuid := '00000000-0000-4000-8000-000000000202';
  v_load uuid := '00000000-0000-4000-8000-000000000203';
  v_generic_load uuid := '00000000-0000-4000-8000-000000000204';
  v_vehicle_one uuid := '00000000-0000-4000-8000-000000000301';
  v_vehicle_two uuid := '00000000-0000-4000-8000-000000000302';
  v_proposal_one uuid;
  v_proposal_two uuid;
  v_proposal_three uuid;
  v_proposal_four uuid;
  v_proposal_five uuid;
  v_result record;
  v_generic_accepted uuid;
  v_load_row public.freight_loads%ROWTYPE;
  v_revision integer;
  v_rejected boolean;
  v_error text;
  v_pickup_start timestamptz := now() + interval '1 day';
  v_pickup_end timestamptz := now() + interval '1 day 2 hours';
BEGIN
  -- Auth identities and public profiles.
  INSERT INTO auth.users (
    id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) VALUES
    (v_buyer, 'authenticated', 'authenticated', 'proposal-buyer@test.agrilink',
      'synthetic-only', now(), '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Comprador QA","user_type":"comprador","identity_document":"QA-PROP-BUYER-001","province_id":"LUANDA","municipality_id":"VIANA"}'::jsonb, now(), now()),
    (v_supplier, 'authenticated', 'authenticated', 'proposal-supplier@test.agrilink',
      'synthetic-only', now(), '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Fornecedor QA","user_type":"agricultor","identity_document":"QA-PROP-SUPPLIER-001","province_id":"LUANDA","municipality_id":"VIANA"}'::jsonb, now(), now()),
    (v_driver_one, 'authenticated', 'authenticated', 'proposal-driver-one@test.agrilink',
      'synthetic-only', now(), '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Motorista QA Um","user_type":"motorista","identity_document":"QA-PROP-DRIVER-001","province_id":"LUANDA","municipality_id":"VIANA","load_capacity_kg":"1000"}'::jsonb, now(), now()),
    (v_driver_two, 'authenticated', 'authenticated', 'proposal-driver-two@test.agrilink',
      'synthetic-only', now(), '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Motorista QA Dois","user_type":"motorista","identity_document":"QA-PROP-DRIVER-002","province_id":"LUANDA","municipality_id":"VIANA","load_capacity_kg":"1000"}'::jsonb, now(), now())
  ON CONFLICT (id) DO NOTHING;

  -- handle_new_user() provisions each public profile from trusted test metadata.
  -- Avoid an UPDATE of user_type: that field is admin-managed after creation.



  INSERT INTO public.driver_licenses (
    driver_id, license_number, license_categories, issued_at, expires_at,
    issuing_authority, verification_status
  ) VALUES
    (v_driver_one, 'QA-LIC-PROP-001', ARRAY['B'], current_date - 365, current_date + 365,
      'QA Authority', 'approved'),
    (v_driver_two, 'QA-LIC-PROP-002', ARRAY['B'], current_date - 365, current_date + 365,
      'QA Authority', 'approved');

  INSERT INTO public.driver_vehicles (
    id, driver_id, vehicle_type, make, model, plate_number, color, capacity_kg,
    condition_notes, brakes_ok, tires_ok, lights_ok, body_condition,
    inspection_valid_until, insurance_valid_until, maintenance_valid_until,
    verification_status, is_active
  ) VALUES
    (v_vehicle_one, v_driver_one, 'carrinha', 'Toyota', 'Dyna QA', 'QA-PROP-001',
      'Branco', 1000, 'Veículo sintético para teste isolado de propostas.',
      true, true, true, 'good', current_date + 180, current_date + 180,
      current_date + 180, 'approved', true),
    (v_vehicle_two, v_driver_two, 'carrinha', 'Isuzu', 'NPR QA', 'QA-PROP-002',
      'Azul', 1000, 'Veículo sintético para teste isolado de propostas.',
      true, true, true, 'good', current_date + 180, current_date + 180,
      current_date + 180, 'approved', true);

  -- Product ownership/status guard mirrors the authenticated producer flow.
  PERFORM set_config('request.jwt.claim.sub', v_supplier::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  INSERT INTO public.products (
    id, user_id, product_type, quantity, harvest_date, price, province_id,
    municipality_id, logistics_access, farmer_name, contact, status, unit,
    location_lat, location_lng
  ) VALUES (
    v_product, v_supplier, 'Tomate QA', 100, current_date, 10000,
    'LUANDA', 'VIANA', 'sim', 'Fornecedor QA', '+244900000001',
    'pending_approval', 'kg', -8.8383, 13.2344
  );

  -- Simulate trusted moderation/provisioning, not a supplier self-approval.
  -- The product owner guard permits a service-role operation only when there
  -- is no end-user identity; keep this narrow and restore the supplier JWT
  -- immediately after the status transition.
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  UPDATE public.products
  SET status = 'active'
  WHERE id = v_product;
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_supplier::text, true);

  -- Pre-order creation must run as its buyer and begin in an allowed intent state.
  PERFORM set_config('request.jwt.claim.sub', v_buyer::text, true);
  INSERT INTO public.pre_orders (
    id, product_id, user_id, quantity, location,
    destination_lat, destination_lng,
    status, payment_status, total_price
  ) VALUES (
    v_pre_order, v_product, v_buyer, 10, 'Viana, Luanda',
    -8.9150, 13.1900,
    'pending', 'unpaid', 100000
  );

  -- The commercial acceptance is a later lifecycle transition, not an INSERT state.
  PERFORM set_config('request.jwt.claim.sub', v_supplier::text, true);
  UPDATE public.pre_orders
  SET status = 'accepted'
  WHERE id = v_pre_order;

  -- The accepted-pre-order trigger creates the freight load itself.
  -- Reuse that row instead of inserting a second row for the unique pre_order_id.
  SELECT fl.id INTO v_load
  FROM public.freight_loads AS fl
  WHERE fl.pre_order_id = v_pre_order;

  IF v_load IS NULL THEN
    RAISE EXCEPTION 'ACCEPTED_PRE_ORDER_MUST_CREATE_FREIGHT_LOAD';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.freight_loads AS fl
    WHERE fl.id = v_load
      AND fl.product_id = v_product
      AND fl.supplier_id = v_supplier
      AND fl.buyer_id = v_buyer
      AND fl.status = 'available'
      AND fl.origin_lat = -8.8383
      AND fl.origin_lng = 13.2344
      AND fl.destination_lat = -8.9150
      AND fl.destination_lng = 13.1900
  ) THEN
    RAISE EXCEPTION 'AUTO_CREATED_FREIGHT_LOAD_MUST_MATCH_ACCEPTED_PRE_ORDER';
  END IF;

  -- First driver submits, retries unchanged (idempotent), then revises.
  PERFORM set_config('request.jwt.claim.sub', v_driver_one::text, true);
  SELECT * INTO v_result FROM public.submit_freight_quote(
    v_load, 'manual', 12000, 12, 30,
    -8.8383, 13.2344, -8.9150, 13.1900,
    v_vehicle_one, -8.8383, 13.2344, -8.9150, 13.1900, v_pickup_start, v_pickup_end, true
  );
  v_proposal_one := v_result.id;

  SELECT * INTO v_result FROM public.submit_freight_quote(
    v_load, 'manual', 12000, 12, 30,
    -8.8383, 13.2344, -8.9150, 13.1900,
    v_vehicle_one, -8.8383, 13.2344, -8.9150, 13.1900, v_pickup_start, v_pickup_end, true
  );
  IF v_result.id IS DISTINCT FROM v_proposal_one OR v_result.revision <> 1 THEN
    RAISE EXCEPTION 'SAME_SUBMISSION_RETRY_MUST_BE_IDEMPOTENT';
  END IF;

  SELECT * INTO v_result FROM public.submit_freight_quote(
    v_load, 'manual', 12500, 12, 30,
    -8.8383, 13.2344, -8.9150, 13.1900,
    v_vehicle_one, -8.8383, 13.2344, -8.9150, 13.1900, v_pickup_start, v_pickup_end, true
  );
  IF v_result.id IS DISTINCT FROM v_proposal_one OR v_result.revision <> 2 THEN
    RAISE EXCEPTION 'PENDING_PROPOSAL_REVISION_MUST_UPDATE_EXISTING_ROW';
  END IF;

  -- A second driver can compete for the same load without taking it.
  PERFORM set_config('request.jwt.claim.sub', v_driver_two::text, true);
  SELECT * INTO v_result FROM public.submit_freight_quote(
    v_load, 'manual', 11000, 12, 30,
    -8.8383, 13.2344, -8.9150, 13.1900,
    v_vehicle_two, -8.8383, 13.2344, -8.9150, 13.1900, v_pickup_start, v_pickup_end, true
  );
  v_proposal_two := v_result.id;

  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_load;
  IF v_load_row.driver_id IS NOT NULL
    OR v_load_row.vehicle_id IS NOT NULL
    OR v_load_row.status <> 'available'
    OR v_load_row.supplier_quote_approved IS TRUE THEN
    RAISE EXCEPTION 'SUBMISSION_MUST_NOT_ASSIGN_OR_AUTO_APPROVE_SUPPLIER';
  END IF;
  IF (SELECT count(*) FROM public.freight_load_proposals
      WHERE freight_load_id = v_load AND status = 'pending') <> 2 THEN
    RAISE EXCEPTION 'TWO_DRIVERS_MUST_HAVE_INDEPENDENT_PENDING_PROPOSALS';
  END IF;

  -- The buyer can reject an individual pending offer without assigning the load.
  PERFORM set_config('request.jwt.claim.sub', v_buyer::text, true);
  PERFORM * FROM public.reject_freight_proposal_by_buyer(v_proposal_two);
  IF (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_two) <> 'rejected'
    OR NOT EXISTS (
      SELECT 1 FROM public.freight_load_proposal_events
      WHERE proposal_id = v_proposal_two AND actor_id = v_buyer AND event_type = 'buyer_rejected'
    ) THEN
    RAISE EXCEPTION 'BUYER_REJECTION_MUST_BE_RECORDED_IN_PROPOSAL_HISTORY';
  END IF;
  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_load;
  IF v_load_row.driver_id IS NOT NULL OR v_load_row.status <> 'available' THEN
    RAISE EXCEPTION 'BUYER_REJECTION_MUST_KEEP_LOAD_AVAILABLE';
  END IF;

  -- The same driver may submit a fresh offer after a buyer rejection.
  PERFORM set_config('request.jwt.claim.sub', v_driver_two::text, true);
  SELECT * INTO v_result FROM public.submit_freight_quote(
    v_load, 'manual', 11200, 12, 30,
    -8.8383, 13.2344, -8.9150, 13.1900,
    v_vehicle_two, -8.8383, 13.2344, -8.9150, 13.1900, v_pickup_start, v_pickup_end, true
  );
  v_proposal_five := v_result.id;
  IF v_proposal_five = v_proposal_two THEN
    RAISE EXCEPTION 'DRIVER_RESUBMISSION_AFTER_BUYER_REJECTION_MUST_CREATE_NEW_PROPOSAL';
  END IF;

  -- Supplier response endpoint cannot approve or reject a driver's offer.
  PERFORM set_config('request.jwt.claim.sub', v_supplier::text, true);
  v_rejected := false;
  BEGIN
    PERFORM * FROM public.respond_to_freight_proposal(v_proposal_five, false);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'SUPPLIER_MUST_NOT_VETO_BUYER_DRIVER_SELECTION';
  END IF;

  -- Buyer selection atomically approves the proposal and assigns driver/vehicle.
  PERFORM set_config('request.jwt.claim.sub', v_buyer::text, true);
  PERFORM * FROM public.select_freight_proposal(v_proposal_five);

  IF (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_one) <> 'superseded'
    OR (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_five) <> 'approved' THEN
    RAISE EXCEPTION 'BUYER_SELECTION_MUST_APPROVE_ONE_PROPOSAL_AND_SUPERSEDE_COMPETITORS';
  END IF;
  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_load;
  IF v_load_row.driver_id IS DISTINCT FROM v_driver_two
    OR v_load_row.vehicle_id IS DISTINCT FROM v_vehicle_two
    OR v_load_row.status <> 'accepted' THEN
    RAISE EXCEPTION 'BUYER_SELECTION_MUST_ASSIGN_DRIVER_ATOMICALLY';
  END IF;

  -- Supplier rejection after assignment is denied and cannot change the assignment.
  PERFORM set_config('request.jwt.claim.sub', v_supplier::text, true);
  v_rejected := false;
  BEGIN
    PERFORM * FROM public.respond_to_freight_proposal(v_proposal_five, false);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected
    OR (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_five) <> 'approved' THEN
    RAISE EXCEPTION 'SUPPLIER_MUST_NOT_REJECT_ASSIGNED_DRIVER';
  END IF;
  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_load;
  IF v_load_row.driver_id IS DISTINCT FROM v_driver_two OR v_load_row.status <> 'accepted' THEN
    RAISE EXCEPTION 'SUPPLIER_REJECTION_ATTEMPT_MUST_NOT_CHANGE_ASSIGNMENT';
  END IF;

  -- Reopen the unpaid load through the audited lifecycle before another offer.
  PERFORM set_config('request.jwt.claim.sub', v_supplier::text, true);
  UPDATE public.freight_loads SET driver_id = NULL, status = 'available' WHERE id = v_load;

  -- Driver one submits a fresh offer after the earlier offer was superseded.
  PERFORM set_config('request.jwt.claim.sub', v_driver_one::text, true);
  SELECT * INTO v_result FROM public.submit_freight_quote(
    v_load, 'manual', 12300, 12, 30,
    -8.8383, 13.2344, -8.9150, 13.1900,
    v_vehicle_one, -8.8383, 13.2344, -8.9150, 13.1900, v_pickup_start, v_pickup_end, true
  );
  v_proposal_three := v_result.id;
  IF v_proposal_three = v_proposal_one THEN
    RAISE EXCEPTION 'RESUBMISSION_AFTER_SUPERSESSION_MUST_CREATE_NEW_PROPOSAL';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_buyer::text, true);
  PERFORM * FROM public.select_freight_proposal(v_proposal_three);
  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_load;
  IF v_load_row.driver_id IS DISTINCT FROM v_driver_one
    OR v_load_row.vehicle_id IS DISTINCT FROM v_vehicle_one
    OR v_load_row.status <> 'accepted' THEN
    RAISE EXCEPTION 'BUYER_SELECTION_MUST_ASSIGN_DRIVER_WITHOUT_SUPPLIER_APPROVAL';
  END IF;

  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_load;
  IF v_load_row.driver_id IS DISTINCT FROM v_driver_one
    OR v_load_row.vehicle_id IS DISTINCT FROM v_vehicle_one
    OR v_load_row.status IS DISTINCT FROM 'accepted'
    OR v_load_row.driver_quote_status IS DISTINCT FROM 'approved'
    OR v_load_row.buyer_quote_approved IS DISTINCT FROM TRUE
    OR v_load_row.supplier_quote_approved IS DISTINCT FROM TRUE
    OR v_load_row.driver_offered_price IS DISTINCT FROM 12300
    OR v_load_row.origin_lat IS DISTINCT FROM -8.8383
    OR v_load_row.destination_lat IS DISTINCT FROM -8.9150 THEN
    RAISE EXCEPTION 'FINAL_SUPPLIER_APPROVAL_MUST_ASSIGN_APPROVED_DRIVER_AND_VEHICLE';
  END IF;

  IF (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_three) <> 'approved'
    OR (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_one) <> 'superseded'
    OR (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_two) <> 'rejected'
    OR (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_five) <> 'superseded'
    OR EXISTS (
      SELECT 1 FROM public.freight_load_proposals
      WHERE freight_load_id = v_load AND status IN ('pending', 'selected')
    ) THEN
    RAISE EXCEPTION 'FINAL_ASSIGNMENT_MUST_CLOSE_ALL_COMPETING_PROPOSALS';
  END IF;

  -- Generic freight (without a marketplace pre-order) keeps its existing
  -- driver-acceptance flow; the commercial approval gate is marketplace-only.
  INSERT INTO public.freight_loads (
    id, created_by, product_id, product_name, weight_kg,
    origin_label, origin_lat, origin_lng,
    destination_label, destination_lat, destination_lng,
    status, supplier_id, currency
  ) VALUES (
    v_generic_load, v_supplier, v_product, 'Carga genérica QA', 10,
    'Viana, Luanda', -8.8383, 13.2344,
    'Luanda QA', -8.9150, 13.1900,
    'available', v_supplier, 'Kz'
  );

  PERFORM set_config('request.jwt.claim.sub', v_driver_one::text, true);
  SELECT public.accept_freight_load(v_generic_load, v_vehicle_one, true)
    INTO v_generic_accepted;
  IF v_generic_accepted IS DISTINCT FROM v_generic_load THEN
    RAISE EXCEPTION 'GENERIC_FREIGHT_ACCEPTANCE_MUST_REMAIN_AVAILABLE';
  END IF;
  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_generic_load;
  IF v_load_row.driver_id IS DISTINCT FROM v_driver_one
    OR v_load_row.vehicle_id IS DISTINCT FROM v_vehicle_one
    OR v_load_row.status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'GENERIC_FREIGHT_ASSIGNMENT_REGRESSION';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.freight_load_proposal_events
    WHERE proposal_id = v_proposal_three AND event_type = 'assigned'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.freight_load_proposal_events
    WHERE proposal_id = v_proposal_five AND event_type = 'superseded'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.freight_load_proposal_events
    WHERE proposal_id = v_proposal_two AND event_type = 'buyer_rejected'
  ) THEN
    RAISE EXCEPTION 'PROPOSAL_AUDIT_EVENTS_MISSING';
  END IF;

  -- Reopening an unpaid load after driver unassignment must close the former
  -- approval and clear every stale commercial flag before another proposal.
  PERFORM set_config('request.jwt.claim.sub', v_supplier::text, true);
  UPDATE public.freight_loads
  SET driver_id = NULL, status = 'available'
  WHERE id = v_load;

  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_load;
  IF v_load_row.driver_id IS NOT NULL
    OR v_load_row.vehicle_id IS NOT NULL
    OR v_load_row.driver_quote_status <> 'not_offered'
    OR v_load_row.buyer_quote_approved IS TRUE
    OR v_load_row.supplier_quote_approved IS TRUE
    OR v_load_row.driver_offered_price IS NOT NULL
    OR v_load_row.status <> 'available'
    OR (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_three) <> 'superseded' THEN
    RAISE EXCEPTION 'REOPENED_MARKETPLACE_LOAD_MUST_CLEAR_STALE_ASSIGNMENT_AND_APPROVALS';
  END IF;

  -- A legacy generic-accept call must not bypass the fresh marketplace proposal.
  PERFORM set_config('request.jwt.claim.sub', v_driver_one::text, true);
  v_rejected := false;
  v_error := NULL;
  BEGIN
    PERFORM public.accept_freight_load(v_load, v_vehicle_one, true);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    GET STACKED DIAGNOSTICS v_error = MESSAGE_TEXT;
    v_rejected := position('Marketplace freight may only be assigned' IN v_error) > 0;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'LEGACY_ACCEPT_RPC_MUST_NOT_BYPASS_MARKETPLACE_PROPOSAL_APPROVAL';
  END IF;

  -- A new driver can now compete; stale approvals cannot authorize the old
  -- generic accept RPC to assign a marketplace load.
  PERFORM set_config('request.jwt.claim.sub', v_driver_two::text, true);
  SELECT * INTO v_result FROM public.submit_freight_quote(
    v_load, 'manual', 11700, 12, 30,
    -8.8383, 13.2344, -8.9150, 13.1900,
    v_vehicle_two, -8.8383, 13.2344, -8.9150, 13.1900, v_pickup_start, v_pickup_end, true
  );
  v_proposal_four := v_result.id;

  PERFORM set_config('request.jwt.claim.sub', v_buyer::text, true);
  PERFORM * FROM public.select_freight_proposal(v_proposal_four);

  SELECT * INTO v_load_row FROM public.freight_loads WHERE id = v_load;
  IF v_load_row.driver_id IS DISTINCT FROM v_driver_two
    OR v_load_row.vehicle_id IS DISTINCT FROM v_vehicle_two
    OR v_load_row.status IS DISTINCT FROM 'accepted'
    OR v_load_row.driver_quote_status IS DISTINCT FROM 'approved'
    OR v_load_row.buyer_quote_approved IS DISTINCT FROM TRUE
    OR v_load_row.supplier_quote_approved IS DISTINCT FROM TRUE
    OR v_load_row.driver_offered_price IS DISTINCT FROM 11700 THEN
    RAISE EXCEPTION 'REASSIGNMENT_AFTER_REOPEN_MUST_REQUIRE_A_FRESH_APPROVED_PROPOSAL';
  END IF;
  IF (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_four) <> 'approved'
    OR (SELECT status FROM public.freight_load_proposals WHERE id = v_proposal_three) <> 'superseded' THEN
    RAISE EXCEPTION 'REASSIGNMENT_MUST_PRESERVE_PREVIOUS_PROPOSAL_HISTORY';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.freight_load_proposal_events
    WHERE proposal_id = v_proposal_three AND event_type = 'superseded'
  ) THEN
    RAISE EXCEPTION 'REOPENED_ASSIGNMENT_SUPERSESSION_EVENT_MISSING';
  END IF;

END;
$runtime$;

-- Exercise the read RPC under the authenticated role so RLS is evaluated
-- exactly as it is for the browser client.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
SET LOCAL ROLE authenticated;
DO $buyer_rls$
BEGIN
  IF (SELECT count(*) FROM public.get_my_freight_proposals()) <> 5 THEN
    RAISE EXCEPTION 'BUYER_RLS_MUST_RETURN_ALL_COMPETING_PROPOSALS';
  END IF;
END;
$buyer_rls$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000102', true);
SET LOCAL ROLE authenticated;
DO $supplier_rls$
BEGIN
  IF (SELECT count(*) FROM public.get_my_freight_proposals()) <> 4 THEN
    RAISE EXCEPTION 'SUPPLIER_RLS_MUST_RETURN_DECIDED_AND_RESPONDED_HISTORY';
  END IF;
END;
$supplier_rls$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000103', true);
SET LOCAL ROLE authenticated;
DO $driver_one_rls$
BEGIN
  IF (SELECT count(*) FROM public.get_my_freight_proposals()) <> 2 THEN
    RAISE EXCEPTION 'DRIVER_RLS_MUST_RETURN_ONLY_OWN_PROPOSALS';
  END IF;
END;
$driver_one_rls$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000104', true);
SET LOCAL ROLE authenticated;
DO $driver_two_rls$
BEGIN
  IF (SELECT count(*) FROM public.get_my_freight_proposals()) <> 3 THEN
    RAISE EXCEPTION 'SECOND_DRIVER_RLS_MUST_RETURN_ONLY_OWN_PROPOSALS';
  END IF;
END;
$driver_two_rls$;
RESET ROLE;

ROLLBACK;
