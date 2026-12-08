-- Enforce administrative approval at the database boundary for every new freight assignment.
-- This protects both current RPCs and any future write path that assigns a driver.
CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.enforce_approved_driver_freight_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_assignment_changed boolean;
  v_user_type text;
  v_email_verified boolean;
  v_license public.driver_licenses%ROWTYPE;
  v_vehicle public.driver_vehicles%ROWTYPE;
BEGIN
  IF NEW.driver_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_assignment_changed := TG_OP = 'INSERT'
    OR NEW.driver_id IS DISTINCT FROM OLD.driver_id
    OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
    OR (NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted');

  IF NOT v_assignment_changed THEN
    RETURN NEW;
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

REVOKE ALL ON FUNCTION private.enforce_approved_driver_freight_assignment()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_approved_driver_freight_assignment
  ON public.freight_loads;

CREATE TRIGGER trg_enforce_approved_driver_freight_assignment
  BEFORE INSERT OR UPDATE OF driver_id, vehicle_id, status
  ON public.freight_loads
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_approved_driver_freight_assignment();

COMMENT ON FUNCTION private.enforce_approved_driver_freight_assignment() IS
  'Database-boundary guard: a new freight assignment requires an email-verified driver, approved current licence, and approved active safe vehicle with sufficient capacity and valid documents.';

-- Notifications must match the same approval rule as assignment.
CREATE OR REPLACE FUNCTION public.notify_verified_drivers_of_preorder_load()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.pre_order_id IS NULL OR NEW.status <> 'available' THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  SELECT DISTINCT
    u.id,
    'freight_load',
    'Nova pré-compra para transporte',
    format(
      'O produto %s tem um pedido aceite de %s kg, de %s para %s. Abre Cargas para rever a rota e apresentar o teu preço.',
      NEW.product_name,
      to_char(NEW.weight_kg, 'FM999G999G999G990D00'),
      NEW.origin_label,
      NEW.destination_label
    ),
    jsonb_build_object(
      'pre_order_id', NEW.pre_order_id,
      'freight_load_id', NEW.id,
      'path', '/cargas'
    )
  FROM public.users AS u
  WHERE u.user_type::text = 'motorista'
    AND u.email_verified IS TRUE
    AND u.id <> NEW.created_by
    AND EXISTS (
      SELECT 1
      FROM public.driver_licenses AS dl
      WHERE dl.driver_id = u.id
        AND dl.verification_status = 'approved'
        AND dl.issued_at <= current_date
        AND dl.expires_at >= current_date
    )
    AND EXISTS (
      SELECT 1
      FROM public.driver_vehicles AS dv
      WHERE dv.driver_id = u.id
        AND dv.is_active IS TRUE
        AND dv.verification_status = 'approved'
        AND dv.capacity_kg >= NEW.weight_kg
        AND dv.brakes_ok IS TRUE
        AND dv.tires_ok IS TRUE
        AND dv.lights_ok IS TRUE
        AND dv.body_condition <> 'needs_attention'
        AND dv.maintenance_valid_until >= current_date
        AND dv.inspection_valid_until >= current_date
        AND dv.insurance_valid_until >= current_date
    );

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_verified_drivers_of_preorder_load()
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.notify_verified_drivers_of_preorder_load() IS
  'Notifies only email-verified drivers with an approved current licence and an approved active safe vehicle with sufficient capacity and valid documents.';
