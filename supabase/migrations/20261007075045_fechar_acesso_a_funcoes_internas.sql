-- Funções executadas internamente por triggers não precisam de acesso via API.
-- Mantemos SECURITY DEFINER para os triggers, mas fechamos EXECUTE para clientes.
-- A cadeia histórica contém funções opcionais em diferentes snapshots; numa
-- instalação limpa, só revogamos permissões das assinaturas efetivamente criadas.
DO $$
DECLARE
  v_signature text;
  v_function regprocedure;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.sync_product_likes_count()',
    'public.release_marketplace_reservation_on_status()',
    'public.handle_updated_at()',
    'public.touch_updated_at()',
    'public.update_updated_at_column()',
    'public.update_conversation_on_message()',
    'public.set_message_conversation()'
  ]
  LOOP
    v_function := to_regprocedure(v_signature);
    IF v_function IS NOT NULL THEN
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION %s FROM anon, authenticated',
        v_function
      );
    END IF;
  END LOOP;
END;
$$;
