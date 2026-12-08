-- Estas tabelas guardam filas, limites, cache e eventos internos.
-- Algumas são criadas em migrações posteriores ou existem apenas em snapshots
-- históricos; aplicar ACL apenas quando a relação já estiver disponível.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'public.email_outbox',
    'public.map_geocoding_cache',
    'public.map_geocoding_state',
    'public.notification_push_queue',
    'public.payment_intent_rate_limits',
    'public.payment_webhook_events',
    'public.api_rate_limits'
  ]
  LOOP
    IF to_regclass(v_table) IS NOT NULL THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE %s FROM anon, authenticated',
        to_regclass(v_table)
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
