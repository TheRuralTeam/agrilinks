BEGIN;

INSERT INTO public.users (id, user_type, email_verified) VALUES
  ('10000000-0000-0000-0000-000000000001', 'fornecedor', true),
  ('10000000-0000-0000-0000-000000000002', 'motorista', true),
  ('10000000-0000-0000-0000-000000000003', 'motorista', true),
  ('10000000-0000-0000-0000-000000000004', 'motorista', true);

INSERT INTO public.driver_licenses (driver_id, verification_status, issued_at, expires_at) VALUES
  ('10000000-0000-0000-0000-000000000002', 'pending_review', current_date - 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000003', 'pending_review', current_date - 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000004', 'pending_review', current_date - 30, current_date + 30);

INSERT INTO public.driver_vehicles (
  driver_id, is_active, verification_status, capacity_kg,
  brakes_ok, tires_ok, lights_ok, body_condition,
  maintenance_valid_until, inspection_valid_until, insurance_valid_until
) VALUES
  ('10000000-0000-0000-0000-000000000002', true, 'pending_review', 1500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000003', true, 'pending_review', 500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date + 30),
  ('10000000-0000-0000-0000-000000000004', true, 'pending_review', 1500,
   true, true, true, 'good', current_date + 30, current_date + 30, current_date - 1);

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
      '10000000-0000-0000-0000-000000000004'
    )
  ) THEN
    RAISE EXCEPTION 'Ineligible driver received a freight notification';
  END IF;
END;
$$;

ROLLBACK;
