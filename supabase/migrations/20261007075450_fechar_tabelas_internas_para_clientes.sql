-- Estas tabelas guardam filas, limites, cache e eventos internos.
-- Os clientes da aplicação não devem consultar ou alterar estes dados diretamente.
-- A reconstrução limpa pode não incluir tabelas legadas/opcionais; aplicar a
-- revogação apenas aos objetos realmente presentes no schema.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'email_outbox',
    'map_geocoding_cache',
    'map_geocoding_state',
    'notification_push_queue',
    'payment_intent_rate_limits',
    'payment_webhook_events',
    'api_rate_limits'
  ]
  LOOP
    IF to_regclass(format('public.%I', v_table)) IS NOT NULL THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE public.%I FROM anon, authenticated',
        v_table
      );
    END IF;
  END LOOP;

  -- O preço do frete pode ser lido pela aplicação autenticada,
  -- mas alterações continuam reservadas às funções administrativas.
  IF to_regclass('public.freight_pricing_settings') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.freight_pricing_settings FROM anon, authenticated;
    GRANT SELECT ON TABLE public.freight_pricing_settings TO authenticated;
  END IF;
END;
$$;
