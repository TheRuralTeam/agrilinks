-- Cache interno de geocodificação: reconstruído aqui porque a tabela
-- existe em produção, mas não tinha uma migração de criação rastreada.
CREATE TABLE IF NOT EXISTS public.map_geocoding_cache (
  query_key text PRIMARY KEY,
  results jsonb NOT NULL,
  cached_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.map_geocoding_cache ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS public.map_geocoding_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_requested_at timestamptz
);
ALTER TABLE public.map_geocoding_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.map_geocoding_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.map_geocoding_state TO service_role;

REVOKE ALL ON TABLE public.map_geocoding_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.map_geocoding_cache TO service_role;

-- Estas tabelas guardam filas, limites, cache e eventos internos.
-- Os clientes da aplicação não devem consultar ou alterar estes dados diretamente.
REVOKE ALL ON TABLE public.email_outbox FROM anon, authenticated;
REVOKE ALL ON TABLE public.map_geocoding_cache FROM anon, authenticated;
REVOKE ALL ON TABLE public.map_geocoding_state FROM anon, authenticated;
REVOKE ALL ON TABLE public.notification_push_queue FROM anon, authenticated;
REVOKE ALL ON TABLE public.payment_intent_rate_limits FROM anon, authenticated;
REVOKE ALL ON TABLE public.payment_webhook_events FROM anon, authenticated;

-- O preço do frete pode ser lido pela aplicação autenticada,
-- mas alterações continuam reservadas às funções administrativas.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.freight_pricing_settings FROM anon, authenticated;
GRANT SELECT ON TABLE public.freight_pricing_settings TO authenticated;

-- Rate limit é controlado pelas funções do banco, não pelo cliente.
REVOKE ALL ON TABLE public.api_rate_limits FROM anon, authenticated;
