-- Internal queues, caches, rate limits and financial configuration.
-- Reconstruct production objects that had no earlier tracked CREATE migration,
-- then close direct client access. Later-created queues apply their own ACLs.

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

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key text PRIMARY KEY,
  window_started timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_rate_limits_updated_at_idx
  ON public.api_rate_limits(updated_at);
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.freight_pricing_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  rate_per_km_per_100kg numeric
    CHECK (rate_per_km_per_100kg IS NULL OR rate_per_km_per_100kg BETWEEN 1 AND 10000000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.users(id),
  base_fare_kz numeric
    CHECK (base_fare_kz IS NULL OR base_fare_kz BETWEEN 0 AND 1000000000000),
  rate_per_km_kz numeric
    CHECK (rate_per_km_kz IS NULL OR rate_per_km_kz BETWEEN 0.01 AND 1000000000),
  rate_per_100kg_kz numeric
    CHECK (rate_per_100kg_kz IS NULL OR rate_per_100kg_kz BETWEEN 0 AND 1000000000000),
  category_multipliers jsonb NOT NULL DEFAULT jsonb_build_object(
    'frutas',1,'citrus',1,'legumes',1,'verduras',1,'cereais',1,'tempero',1,
    'pescado',1,'carnes',1,'ovos',1,'paes',1,'lacteos',1,'bebidas',1
  ) CHECK (jsonb_typeof(category_multipliers) = 'object')
);
ALTER TABLE public.freight_pricing_settings ENABLE ROW LEVEL SECURITY;

-- These tables are service-owned. Admin clients use the dedicated SECURITY
-- DEFINER RPC for freight pricing; no direct table SELECT is granted.
REVOKE ALL ON TABLE public.email_outbox FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.map_geocoding_cache FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.map_geocoding_state FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.payment_intent_rate_limits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.payment_webhook_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.api_rate_limits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.freight_pricing_settings FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.map_geocoding_cache TO service_role;
GRANT ALL ON TABLE public.map_geocoding_state TO service_role;
GRANT ALL ON TABLE public.api_rate_limits TO service_role;
GRANT ALL ON TABLE public.freight_pricing_settings TO service_role;
