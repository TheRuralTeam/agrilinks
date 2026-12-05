CREATE OR REPLACE FUNCTION public.release_marketplace_reservation(p_order_id uuid, p_expired boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_order public.pre_orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.pre_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT v_order.stock_reserved THEN RETURN; END IF;

  UPDATE public.products
  SET reserved_quantity = GREATEST(COALESCE(reserved_quantity,0) - v_order.quantity, 0),
      updated_at = now()
  WHERE id = v_order.product_id;

  UPDATE public.pre_orders
  SET stock_reserved = false,
      status = CASE WHEN p_expired THEN 'expired' ELSE status END,
      updated_at = now()
  WHERE id = p_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_marketplace_reservation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('accepted','completed') AND OLD.status NOT IN ('accepted','completed') AND NEW.stock_reserved THEN
    UPDATE public.products
    SET quantity = quantity - NEW.quantity,
        reserved_quantity = GREATEST(COALESCE(reserved_quantity,0) - NEW.quantity, 0),
        updated_at = now()
    WHERE id = NEW.product_id
      AND quantity >= NEW.quantity
      AND COALESCE(reserved_quantity,0) >= NEW.quantity;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'STOCK_COMMIT_FAILED';
    END IF;

    NEW.stock_reserved := false;
    NEW.reservation_expires_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_marketplace_reservations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN
    SELECT id FROM public.pre_orders
    WHERE status = 'pending'
      AND stock_reserved = true
      AND reservation_expires_at IS NOT NULL
      AND reservation_expires_at <= now()
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public.release_marketplace_reservation(r.id, true);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

DROP TRIGGER IF EXISTS trg_consume_marketplace_reservation ON public.pre_orders;
CREATE TRIGGER trg_consume_marketplace_reservation
BEFORE UPDATE OF status ON public.pre_orders
FOR EACH ROW EXECUTE FUNCTION public.consume_marketplace_reservation();

REVOKE ALL ON FUNCTION public.release_marketplace_reservation(uuid,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_marketplace_reservation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.expire_marketplace_reservations() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
    PERFORM cron.schedule('agrilink-expire-marketplace-reservations','*/1 * * * *','SELECT public.expire_marketplace_reservations()');
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;