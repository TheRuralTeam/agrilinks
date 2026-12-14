BEGIN;

INSERT INTO public.users (id, user_type, email_verified) VALUES
  ('10000000-0000-0000-0000-000000000001', 'fornecedor', true),
  ('10000000-0000-0000-0000-000000000002', 'motorista', true),
  ('10000000-0000-0000-0000-000000000003', 'motorista', true),
  ('10000000-0000-0000-0000-000000000004', 'motorista', true),
  ('10000000-0000-0000-0000-000000000005', 'motorista', true),
  ('10000000-0000-0000-0000-000000000006', 'motorista', true),
  ('10000000-0000-0000-0000-000000000007', 'motorista', true);

INSERT INTO public.driver_licenses (driver_id, verification_status, issued_at, expires_at) VALUES
  ('10000000-0000-0000-0000-000000000002', 'approved', current_date - 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000003', 'pending_review', current_date - 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000004', 'approved', current_date - 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000005', 'approved', current_date - 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000006', 'pending_review', current_date - 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000007', 'pending_review', current_date - 30, current_date + 30);

INSERT INTO public.driver_vehicles (
  driver_id, is_active, verification_status, capacity_kg,
  brakes_ok, tires_ok, lights_ok, body_condition,
  maintenance_valid_until, inspection_valid_until, insurance_valid_until
) VALUES
  ('10000000-0000-0000-0000-000000000002', true, 'approved', 1500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000003', true, 'pending_review', 500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000004', true, 'approved', 1500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date - 1),
  ('10000000-0000-0000-0000-000000000005', true, 'pending_review', 1500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000006', true, 'approved', 1500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000007', true, 'pending_review', 1500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date + 30);

CREATE TRIGGER trg_notify_verified_drivers_of_preorder_load
AFTER INSERT ON public.freight_loads
FOR EACH ROW
EXECUTE FUNCTION public.notify_verified_drivers_of_preorder_load();

INSERT INTO public.freight_loads (
  id, pre_order_id, status, created_by, product_name, weight_kg, origin_label, destination_label
) VALUES (
  '20000000-0000-0000-0000-000000000001',
  '30000000-0000-0000-0000-000000000001',
  'available',
  '10000000-0000-0000-0000-000000000001',
  'Milho', 1000, 'Huambo', 'Luanda'
);

DO $$
BEGIN
  IF to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy quote RPC was not removed';
  END IF;
  IF (SELECT count(*) FROM public.notifications WHERE type = 'freight_load') <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one notification for the eligible driver';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.notifications
    WHERE user_id = '10000000-0000-0000-0000-000000000002'
      AND metadata->>'freight_load_id' = '20000000-0000-0000-0000-000000000001'
  ) THEN
    RAISE EXCEPTION 'Eligible driver with a valid registered vehicle was not notified';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.notifications
    WHERE user_id IN (
      '10000000-0000-0000-0000-000000000003',
      '10000000-0000-0000-0000-000000000004',
      '10000000-0000-0000-0000-000000000005',
      '10000000-0000-0000-0000-000000000006'
    )
  ) THEN
    RAISE EXCEPTION 'Driver with pending review, expired documents, or pending vehicle received a freight notification';
  END IF;
END;
$$;

-- Marketplace assignment must fail closed until the proposal schema and
-- buyer/supplier approval lifecycle are installed by the forward migrations.
DO $marketplace_gate_test$
BEGIN
  BEGIN
    UPDATE public.freight_loads
    SET driver_id = '10000000-0000-0000-0000-000000000002',
        vehicle_id = (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000002'),
        status = 'accepted'
    WHERE id = '20000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'Expected marketplace assignment to remain blocked until proposal approvals are available';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;
END;
$marketplace_gate_test$;

-- Keep driver-eligibility assertions on a generic freight row. Marketplace
-- assignments additionally require the buyer/supplier proposal approvals tested
-- by competing_freight_proposals_contract.test.sql.
INSERT INTO public.freight_loads (
  id, pre_order_id, status, created_by, product_name, weight_kg, origin_label, destination_label
) VALUES (
  '20000000-0000-0000-0000-000000000007',
  NULL,
  'available',
  '10000000-0000-0000-0000-000000000001',
  'Milho', 1000, 'Huambo', 'Luanda'
);

-- Approved driver + approved vehicle can be assigned.
UPDATE public.freight_loads
SET driver_id = '10000000-0000-0000-0000-000000000002',
    vehicle_id = (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000002'),
    status = 'accepted'
WHERE id = '20000000-0000-0000-0000-000000000007';

-- A pending licence must be rejected even when the vehicle is approved.
DO $$
BEGIN
  BEGIN
    UPDATE public.freight_loads
    SET driver_id = '10000000-0000-0000-0000-000000000006',
        vehicle_id = (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000006'),
        status = 'accepted'
    WHERE id = '20000000-0000-0000-0000-000000000007';
    RAISE EXCEPTION 'Expected pending licence assignment to be rejected';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;

  -- An approved licence does not compensate for a vehicle pending review.
  BEGIN
    UPDATE public.freight_loads
    SET driver_id = '10000000-0000-0000-0000-000000000005',
        vehicle_id = (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000005'),
        status = 'accepted'
    WHERE id = '20000000-0000-0000-0000-000000000007';
    RAISE EXCEPTION 'Expected pending vehicle assignment to be rejected';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;

  -- Expired insurance blocks assignment even when both reviews are approved.
  BEGIN
    UPDATE public.freight_loads
    SET driver_id = '10000000-0000-0000-0000-000000000004',
        vehicle_id = (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000004'),
        status = 'accepted'
    WHERE id = '20000000-0000-0000-0000-000000000007';
    RAISE EXCEPTION 'Expected expired insurance assignment to be rejected';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;
END;
$$;

-- Additional database-boundary regressions for the forward-only production migration.
INSERT INTO public.freight_loads (
  id, pre_order_id, status, created_by, product_name, weight_kg, origin_label, destination_label
) VALUES (
  '20000000-0000-0000-0000-000000000002',
  NULL,
  'available',
  '10000000-0000-0000-0000-000000000001',
  'Feijão', 2000, 'Huambo', 'Luanda'
);

DO $$
BEGIN
  -- A valid driver cannot be assigned without an explicit registered vehicle.
  BEGIN
    UPDATE public.freight_loads
    SET driver_id = '10000000-0000-0000-0000-000000000002',
        vehicle_id = NULL,
        status = 'accepted'
    WHERE id = '20000000-0000-0000-0000-000000000002';
    RAISE EXCEPTION 'Expected assignment without vehicle to be rejected';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;

  -- Registered vehicle capacity must cover the freight weight.
  BEGIN
    UPDATE public.freight_loads
    SET driver_id = '10000000-0000-0000-0000-000000000002',
        vehicle_id = (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000002'),
        status = 'accepted'
    WHERE id = '20000000-0000-0000-0000-000000000002';
    RAISE EXCEPTION 'Expected insufficient vehicle capacity to be rejected';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    NULL;
  END;

  -- A freight creator cannot assign themselves as the delivery driver.
  BEGIN
    INSERT INTO public.freight_loads (
      id, pre_order_id, status, created_by, product_name, weight_kg,
      origin_label, destination_label, driver_id, vehicle_id
    ) VALUES (
      '20000000-0000-0000-0000-000000000003',
      NULL,
      'accepted',
      '10000000-0000-0000-0000-000000000002',
      'Milho', 100, 'Huambo', 'Luanda',
      '10000000-0000-0000-0000-000000000002',
      (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000002')
    );
    RAISE EXCEPTION 'Expected self-assignment to be rejected';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
END;
$$;


-- Existing available loads must be delivered to a driver who becomes eligible later.
INSERT INTO public.freight_loads (
  id, pre_order_id, status, created_by, product_name, weight_kg, origin_label, destination_label
) VALUES (
  '20000000-0000-0000-0000-000000000004',
  '30000000-0000-0000-0000-000000000004',
  'available',
  '10000000-0000-0000-0000-000000000001',
  'Arroz', 900, 'Malanje', 'Luanda'
);

UPDATE public.driver_licenses
SET verification_status = 'approved'
WHERE driver_id = '10000000-0000-0000-0000-000000000007';

-- The vehicle is still pending, so licence approval alone must not notify.
DO $notify_test$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.notifications
    WHERE user_id = '10000000-0000-0000-0000-000000000007'
      AND metadata->>'freight_load_id' = '20000000-0000-0000-0000-000000000004'
  ) THEN
    RAISE EXCEPTION 'Driver was notified before vehicle approval';
  END IF;
END;
$notify_test$;

UPDATE public.driver_vehicles
SET verification_status = 'approved'
WHERE driver_id = '10000000-0000-0000-0000-000000000007';

DO $notify_test$
BEGIN
  IF (
    SELECT count(*) FROM public.notifications
    WHERE user_id = '10000000-0000-0000-0000-000000000007'
      AND metadata->>'freight_load_id' = '20000000-0000-0000-0000-000000000004'
  ) <> 1 THEN
    RAISE EXCEPTION 'Newly eligible driver was not notified exactly once about the existing load';
  END IF;
END;
$notify_test$;

-- Repeated eligible vehicle updates must not duplicate the same load notification.
UPDATE public.driver_vehicles
SET maintenance_valid_until = current_date + 31
WHERE driver_id = '10000000-0000-0000-0000-000000000007';

DO $notify_test$
BEGIN
  IF (
    SELECT count(*) FROM public.notifications
    WHERE user_id = '10000000-0000-0000-0000-000000000007'
      AND metadata->>'freight_load_id' = '20000000-0000-0000-0000-000000000004'
  ) <> 1 THEN
    RAISE EXCEPTION 'Repeated eligibility update duplicated the load notification';
  END IF;
END;
$notify_test$;



-- INSERT must be guarded too; a pending licence cannot be assigned by bypassing the quote RPC.
DO $dispatch_insert_test$
BEGIN
  BEGIN
    INSERT INTO public.freight_loads (
      id, pre_order_id, status, created_by, product_name, weight_kg,
      origin_label, destination_label, driver_id, vehicle_id
    ) VALUES (
      '20000000-0000-0000-0000-000000000005',
      NULL,
      'accepted',
      '10000000-0000-0000-0000-000000000001',
      'Feijão', 100, 'Huambo', 'Luanda',
      '10000000-0000-0000-0000-000000000006',
      (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000006')
    );
    RAISE EXCEPTION 'Expected INSERT with pending licence to be rejected';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;

  -- An approved licence does not permit INSERT with a vehicle pending review.
  BEGIN
    INSERT INTO public.freight_loads (
      id, pre_order_id, status, created_by, product_name, weight_kg,
      origin_label, destination_label, driver_id, vehicle_id
    ) VALUES (
      '20000000-0000-0000-0000-000000000006',
      NULL,
      'accepted',
      '10000000-0000-0000-0000-000000000001',
      'Feijão', 100, 'Huambo', 'Luanda',
      '10000000-0000-0000-0000-000000000005',
      (SELECT id FROM public.driver_vehicles WHERE driver_id = '10000000-0000-0000-0000-000000000005')
    );
    RAISE EXCEPTION 'Expected INSERT with pending vehicle to be rejected';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
END;
$dispatch_insert_test$;

ROLLBACK;
