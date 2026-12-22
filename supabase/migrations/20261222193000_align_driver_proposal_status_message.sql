-- Keep the driver's post-selection status message aligned with the buyer-final decision.
DO $migration$
DECLARE
  v_definition text;
  v_updated text;
BEGIN
  SELECT pg_get_functiondef(
    'public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)'::regprocedure
  ) INTO v_definition;

  v_updated := replace(
    v_definition,
    'A tua proposta já foi seleccionada. Aguarda a decisão do fornecedor.',
    'A tua proposta já foi seleccionada pelo comprador. Aguarda a confirmação do pagamento para preparar a recolha.'
  );

  IF v_updated = v_definition THEN
    RAISE EXCEPTION 'EXPECTED_LEGACY_SUPPLIER_DECISION_MESSAGE_NOT_FOUND';
  END IF;

  EXECUTE v_updated;
END;
$migration$;
