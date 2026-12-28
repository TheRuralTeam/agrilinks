-- Notify only drivers who can actually propose for this load. Keep the
-- notification audience aligned with the secure driver dispatch feed.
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
  SELECT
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
  FROM public.users u
  JOIN public.pre_orders po
    ON po.id = NEW.pre_order_id
  WHERE u.user_type::text = 'motorista'
    AND u.email_verified IS TRUE
    AND u.id <> NEW.created_by
    AND po.status::text = 'accepted'
    AND coalesce(po.payment_status, 'unpaid') = 'unpaid'
    AND EXISTS (
      SELECT 1
      FROM public.driver_licenses dl
      WHERE dl.driver_id = u.id
        AND dl.verification_status = 'approved'
        AND dl.issued_at <= current_date
        AND dl.expires_at >= current_date
    )
    AND EXISTS (
      SELECT 1
      FROM public.driver_vehicles dv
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
GRANT EXECUTE ON FUNCTION public.notify_verified_drivers_of_preorder_load()
  TO service_role;
