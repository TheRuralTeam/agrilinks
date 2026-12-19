-- Remove PL/pgSQL output-column collision in the authorized-recipient checkout RPC.
-- RETURNS TABLE exposes pre_order_id as a PL/pgSQL variable, so ON CONFLICT
-- (pre_order_id) is ambiguous. Target the existing primary-key constraint by name.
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
    'ON CONFLICT (pre_order_id) DO UPDATE',
    'ON CONFLICT ON CONSTRAINT marketplace_payment_terms_pkey DO UPDATE'
  );

  IF v_patched = v_definition THEN
    IF position(
      'ON CONFLICT ON CONSTRAINT marketplace_payment_terms_pkey DO UPDATE'
      in v_definition
    ) > 0 THEN
      RAISE NOTICE 'Checkout commission upsert already targets the named primary key.';
    ELSE
      RAISE EXCEPTION 'Expected ambiguous ON CONFLICT target was not found; migration stopped.';
    END IF;
  ELSE
    EXECUTE v_patched;
  END IF;
END
$migration$;
