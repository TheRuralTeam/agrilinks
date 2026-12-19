-- Fix PL/pgSQL name collision: RETURNS TABLE exposes pre_order_id as an
-- output variable, so references to freight_loads.pre_order_id must be qualified.
DO $migration$
DECLARE
  v_definition text;
  v_patched text;
BEGIN
  SELECT pg_get_functiondef(
    'public.create_authorized_recipient_payment_intent(uuid,uuid,uuid)'::regprocedure
  ) INTO v_definition;

  v_patched := replace(
    v_definition,
    E'FROM public.freight_loads\n  WHERE pre_order_id = p_pre_order_id\n  ORDER BY created_at DESC',
    E'FROM public.freight_loads AS fl\n  WHERE fl.pre_order_id = p_pre_order_id\n  ORDER BY fl.created_at DESC'
  );

  IF v_patched = v_definition THEN
    IF position('WHERE fl.pre_order_id = p_pre_order_id' in v_definition) > 0 THEN
      RAISE NOTICE 'Checkout function already contains qualified freight-load references.';
    ELSE
      RAISE EXCEPTION 'Expected ambiguous freight_loads reference was not found; migration stopped.';
    END IF;
  ELSE
    EXECUTE v_patched;
  END IF;
END
$migration$;
