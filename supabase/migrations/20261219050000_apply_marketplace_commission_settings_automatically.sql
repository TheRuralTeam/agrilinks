-- Apply the active marketplace commission settings automatically to every checkout.
-- The global finance settings are the source of truth; the per-order row is a snapshot
-- created atomically when a payment intent is created.

DO $migration$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  v_definition := pg_get_functiondef('public.get_marketplace_checkout_summary(uuid)'::regprocedure);

  v_old := $old$
  if not exists (
    select 1 from public.marketplace_payment_terms terms
    where terms.pre_order_id = v_order.id
      and terms.supplier_commission_rate = 10.00
      and terms.freight_commission_rate between 8.00 and 10.00
  ) then
    return query select v_order.id, v_order.total_price, v_freight,
      v_order.total_price + v_freight, 'AOA'::text, false, 'FINANCIAL_TERMS_REQUIRED'::text;
    return;
  end if;
$old$;

  v_new := $new$
  if not exists (
    select 1 from public.marketplace_commission_settings settings
    where settings.singleton is true
      and settings.supplier_commission_rate = 10.00
      and settings.freight_commission_rate between 8.00 and 10.00
  ) then
    return query select v_order.id, v_order.total_price, v_freight,
      v_order.total_price + v_freight, 'AOA'::text, false, 'FINANCIAL_TERMS_REQUIRED'::text;
    return;
  end if;
$new$;

  IF position(v_old in v_definition) = 0 THEN
    IF position('marketplace_commission_settings' in lower(v_definition)) = 0 THEN
      RAISE EXCEPTION 'Could not locate commission policy in get_marketplace_checkout_summary';
    END IF;
  ELSE
    EXECUTE replace(v_definition, v_old, v_new);
  END IF;

  v_definition := pg_get_functiondef(
    'public.create_authorized_recipient_payment_intent(uuid,uuid,uuid)'::regprocedure
  );

  v_old := $old$
  IF NOT EXISTS (
    SELECT 1 FROM public.marketplace_payment_terms terms
    WHERE terms.pre_order_id = v_order.id
      AND terms.supplier_commission_rate = v_supplier_commission_rate
      AND terms.freight_commission_rate = v_freight_commission_rate
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_TERMS_REQUIRED' USING errcode = '22023';
  END IF;
$old$;

  v_new := $new$
  -- Persist the active finance configuration as this operation's immutable checkout basis.
  INSERT INTO public.marketplace_payment_terms (
    pre_order_id, supplier_commission_rate, freight_commission_rate,
    configured_by, configured_at
  ) VALUES (
    v_order.id, v_supplier_commission_rate, v_freight_commission_rate,
    auth.uid(), now()
  )
  ON CONFLICT (pre_order_id) DO UPDATE
    SET supplier_commission_rate = EXCLUDED.supplier_commission_rate,
        freight_commission_rate = EXCLUDED.freight_commission_rate,
        configured_by = EXCLUDED.configured_by,
        configured_at = EXCLUDED.configured_at;
$new$;

  IF position(v_old in v_definition) = 0 THEN
    -- A preceding migration may already have installed the snapshot logic.
    -- Compare case-insensitively because pg_get_functiondef preserves source casing.
    IF position('insert into public.marketplace_payment_terms' in lower(v_definition)) = 0 THEN
      RAISE EXCEPTION 'Could not locate commission snapshot logic in create_authorized_recipient_payment_intent';
    END IF;
  ELSE
    EXECUTE replace(v_definition, v_old, v_new);
  END IF;
END
$migration$;
