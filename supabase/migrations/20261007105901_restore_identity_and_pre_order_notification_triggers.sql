-- Restore triggers that existed in the linked schema and in the archived
-- 20261007090000 functional-hardening migration, but were omitted from the
-- active migration directory. The shared identity trigger function is created
-- by 20261007105900 immediately before this file.

DROP TRIGGER IF EXISTS trg_require_identity_for_product ON public.products;
CREATE TRIGGER trg_require_identity_for_product
BEFORE INSERT ON public.products
FOR EACH ROW EXECUTE FUNCTION public.enforce_identity_for_market_action();

DROP TRIGGER IF EXISTS trg_require_identity_for_pre_order ON public.pre_orders;
CREATE TRIGGER trg_require_identity_for_pre_order
BEFORE INSERT ON public.pre_orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_identity_for_market_action();

DROP TRIGGER IF EXISTS trg_require_identity_for_ficha ON public.fichas_recebimento;
CREATE TRIGGER trg_require_identity_for_ficha
BEFORE INSERT ON public.fichas_recebimento
FOR EACH ROW EXECUTE FUNCTION public.enforce_identity_for_market_action();

CREATE OR REPLACE FUNCTION public.notify_pre_order_acceptance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_product_name text;
  v_supplier_name text;
  v_total numeric;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'accepted' THEN
    SELECT p.product_type, u.full_name
    INTO v_product_name, v_supplier_name
    FROM public.products p
    LEFT JOIN public.users u ON u.id = p.user_id
    WHERE p.id = NEW.product_id;

    v_total := COALESCE(NEW.quantity::numeric * NEW.unit_price, 0);

    IF NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = NEW.user_id
        AND n.type = 'pre_order_accepted'
        AND n.metadata->>'pre_order_id' = NEW.id::text
    ) THEN
      PERFORM public.create_notification(
        NEW.user_id,
        'pre_order_accepted',
        'Pré-compra aceite',
        format(
          'A sua pré-compra de %s kg de %s foi aceite. Total: %s Kz.',
          NEW.quantity,
          COALESCE(v_product_name, 'produto'),
          to_char(v_total, 'FM999G999G999G990D00')
        ),
        jsonb_build_object(
          'pre_order_id', NEW.id,
          'product_id', NEW.product_id,
          'quantity', NEW.quantity,
          'unit_price', NEW.unit_price,
          'total_price', v_total,
          'pickup_location', (
            SELECT concat_ws(', ', p.municipality_id, p.province_id)
            FROM public.products p WHERE p.id = NEW.product_id
          ),
          'receiving_point', NEW.location,
          'supplier_name', v_supplier_name
        )
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_identity_for_market_action() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_identity_for_market_action() TO authenticated;
REVOKE ALL ON FUNCTION public.notify_pre_order_acceptance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_pre_order_acceptance() TO authenticated;

DROP TRIGGER IF EXISTS notify_pre_order_accepted ON public.pre_orders;
CREATE TRIGGER notify_pre_order_accepted
AFTER UPDATE OF status ON public.pre_orders
FOR EACH ROW EXECUTE FUNCTION public.notify_pre_order_acceptance();
