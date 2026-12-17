-- Fix PL/pgSQL output-column ambiguity in authorized recipient checkout.
-- The RETURNS TABLE output includes pre_order_id, so table predicates must be qualified.
do $migration$
declare
  v_definition text;
  v_freight_old text := E'from public.freight_loads\n  where pre_order_id = p_pre_order_id';
  v_freight_new text := E'from public.freight_loads as fl\n  where fl.pre_order_id = p_pre_order_id';
  v_terms_old text := E'from public.marketplace_payment_terms\n  where pre_order_id = p_pre_order_id';
  v_terms_new text := E'from public.marketplace_payment_terms as mt\n  where mt.pre_order_id = p_pre_order_id';
begin
  v_definition := pg_get_functiondef(
    'public.create_authorized_recipient_payment_intent(uuid,uuid,uuid)'::regprocedure
  );

  if position(v_freight_old in v_definition) = 0 then
    raise exception 'EXPECTED_FREIGHT_PREDICATE_NOT_FOUND';
  end if;
  if position(v_terms_old in v_definition) = 0 then
    raise exception 'EXPECTED_PAYMENT_TERMS_PREDICATE_NOT_FOUND';
  end if;

  v_definition := replace(v_definition, v_freight_old, v_freight_new);
  v_definition := replace(v_definition, v_terms_old, v_terms_new);
  execute v_definition;
end
$migration$;
