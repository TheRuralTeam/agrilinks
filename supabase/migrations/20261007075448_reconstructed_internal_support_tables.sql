-- Reconstructed baselines for internal tables present in the linked
-- Supabase catalog but absent from the repository's historical CREATE TABLE
-- chain. Definitions are derived from the read-only production catalog and
-- the supplied schema snapshot; they are not claimed to be original DDL.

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

CREATE TABLE IF NOT EXISTS public.freight_pricing_settings (
  id boolean NOT NULL DEFAULT true,
  rate_per_km_per_100kg numeric,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.users(id),
  base_fare_kz numeric,
  rate_per_km_kz numeric,
  rate_per_100kg_kz numeric,
  category_multipliers jsonb NOT NULL DEFAULT jsonb_build_object(
    'frutas', 1, 'citrus', 1, 'legumes', 1, 'verduras', 1,
    'cereais', 1, 'tempero', 1, 'pescado', 1, 'carnes', 1,
    'ovos', 1, 'paes', 1, 'lacteos', 1, 'bebidas', 1
  ),
  CONSTRAINT freight_pricing_settings_pkey PRIMARY KEY (id),
  CONSTRAINT freight_pricing_settings_id_check CHECK (id),
  CONSTRAINT freight_pricing_settings_rate_per_km_per_100kg_check
    CHECK (rate_per_km_per_100kg IS NULL OR rate_per_km_per_100kg BETWEEN 1 AND 10000000),
  CONSTRAINT freight_pricing_base_fare_check
    CHECK (base_fare_kz IS NULL OR base_fare_kz BETWEEN 0 AND 1000000000000),
  CONSTRAINT freight_pricing_per_km_check
    CHECK (rate_per_km_kz IS NULL OR rate_per_km_kz BETWEEN 0.01 AND 1000000000),
  CONSTRAINT freight_pricing_per_100kg_check
    CHECK (rate_per_100kg_kz IS NULL OR rate_per_100kg_kz BETWEEN 0 AND 1000000000000),
  CONSTRAINT freight_pricing_category_multipliers_check
    CHECK (jsonb_typeof(category_multipliers) = 'object')
);

ALTER TABLE public.freight_pricing_settings ENABLE ROW LEVEL SECURITY;
