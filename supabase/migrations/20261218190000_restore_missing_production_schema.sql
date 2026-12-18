BEGIN;
-- Reconstruct production-backed application objects missing from clean replay.
-- Conditional DDL preserves all existing production rows and configuration.
CREATE SCHEMA IF NOT EXISTS security;
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS security.account_recovery_codes (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  code_hash text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  used_at timestamp with time zone,
  expires_at timestamp with time zone,
  CONSTRAINT account_recovery_codes_code_hash_key UNIQUE (code_hash),
  CONSTRAINT account_recovery_codes_pkey PRIMARY KEY (id),
  CONSTRAINT account_recovery_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS security.firewall_blocks (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  identifier text NOT NULL,
  identifier_type text NOT NULL,
  reason text NOT NULL,
  severity text DEFAULT 'medium'::text NOT NULL,
  expires_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid,
  CONSTRAINT firewall_blocks_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id),
  CONSTRAINT firewall_blocks_identifier_type_check CHECK (identifier_type = ANY (ARRAY['ip'::text, 'user'::text, 'fingerprint'::text, 'email'::text])),
  CONSTRAINT firewall_blocks_pkey PRIMARY KEY (id),
  CONSTRAINT firewall_blocks_severity_check CHECK (severity = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text]))
);

CREATE TABLE IF NOT EXISTS security.firewall_events (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  identifier text,
  identifier_type text,
  user_id uuid,
  action text NOT NULL,
  route text,
  method text,
  status_code integer,
  risk_score integer DEFAULT 0 NOT NULL,
  reason text,
  user_agent text,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT firewall_events_pkey PRIMARY KEY (id),
  CONSTRAINT firewall_events_risk_score_check CHECK (risk_score >= 0 AND risk_score <= 100),
  CONSTRAINT firewall_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id)
);

CREATE TABLE IF NOT EXISTS security.login_device_challenges (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  ip_hash text NOT NULL,
  ip_display text NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  consumed_at timestamp with time zone,
  attempts integer DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT login_device_challenges_pkey PRIMARY KEY (id),
  CONSTRAINT login_device_challenges_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS security.registration_ip_claims (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  ip_hash text NOT NULL,
  registered_user_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  CONSTRAINT registration_ip_claims_ip_hash_key UNIQUE (ip_hash),
  CONSTRAINT registration_ip_claims_pkey PRIMARY KEY (id),
  CONSTRAINT registration_ip_claims_registered_user_id_fkey FOREIGN KEY (registered_user_id) REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS security.trusted_devices (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  device_token_hash text NOT NULL,
  ip_hash text NOT NULL,
  user_agent_hash text,
  label text,
  first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
  last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
  revoked_at timestamp with time zone,
  CONSTRAINT trusted_devices_device_token_hash_key UNIQUE (device_token_hash),
  CONSTRAINT trusted_devices_pkey PRIMARY KEY (id),
  CONSTRAINT trusted_devices_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS security.trusted_login_ips (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  ip_hash text NOT NULL,
  first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
  last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
  label text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT trusted_login_ips_pkey PRIMARY KEY (id),
  CONSTRAINT trusted_login_ips_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT trusted_login_ips_user_id_ip_hash_key UNIQUE (user_id, ip_hash)
);

CREATE TABLE IF NOT EXISTS security.user_security_pins (
  user_id uuid NOT NULL,
  pin_hash text NOT NULL,
  failed_attempts integer DEFAULT 0 NOT NULL,
  locked_until timestamp with time zone,
  last_used_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT user_security_pins_failed_attempts_ck CHECK (failed_attempts >= 0),
  CONSTRAINT user_security_pins_pkey PRIMARY KEY (user_id),
  CONSTRAINT user_security_pins_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key text NOT NULL,
  window_started timestamp with time zone DEFAULT now() NOT NULL,
  request_count integer DEFAULT 0 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT api_rate_limits_pkey PRIMARY KEY (bucket_key)
);

CREATE TABLE IF NOT EXISTS public.freight_pricing_settings (
  id boolean DEFAULT true NOT NULL,
  rate_per_km_per_100kg numeric,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_by uuid,
  base_fare_kz numeric,
  rate_per_km_kz numeric,
  rate_per_100kg_kz numeric,
  category_multipliers jsonb DEFAULT jsonb_build_object('frutas', 1, 'citrus', 1, 'legumes', 1, 'verduras', 1, 'cereais', 1, 'tempero', 1, 'pescado', 1, 'carnes', 1, 'ovos', 1, 'paes', 1, 'lacteos', 1, 'bebidas', 1) NOT NULL,
  CONSTRAINT freight_pricing_base_fare_check CHECK (base_fare_kz IS NULL OR base_fare_kz >= 0::numeric AND base_fare_kz <= '1000000000000'::bigint::numeric),
  CONSTRAINT freight_pricing_category_multipliers_check CHECK (jsonb_typeof(category_multipliers) = 'object'::text),
  CONSTRAINT freight_pricing_per_100kg_check CHECK (rate_per_100kg_kz IS NULL OR rate_per_100kg_kz >= 0::numeric AND rate_per_100kg_kz <= '1000000000000'::bigint::numeric),
  CONSTRAINT freight_pricing_per_km_check CHECK (rate_per_km_kz IS NULL OR rate_per_km_kz >= 0.01 AND rate_per_km_kz <= 1000000000::numeric),
  CONSTRAINT freight_pricing_settings_id_check CHECK (id),
  CONSTRAINT freight_pricing_settings_pkey PRIMARY KEY (id),
  CONSTRAINT freight_pricing_settings_rate_per_km_per_100kg_check CHECK (rate_per_km_per_100kg IS NULL OR rate_per_km_per_100kg >= 1::numeric AND rate_per_km_per_100kg <= 10000000::numeric),
  CONSTRAINT freight_pricing_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS public.map_geocoding_cache (
  query_key text NOT NULL,
  results jsonb NOT NULL,
  cached_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT map_geocoding_cache_pkey PRIMARY KEY (query_key)
);

CREATE TABLE IF NOT EXISTS public.map_geocoding_state (
  singleton boolean DEFAULT true NOT NULL,
  last_requested_at timestamp with time zone,
  CONSTRAINT map_geocoding_state_pkey PRIMARY KEY (singleton),
  CONSTRAINT map_geocoding_state_singleton_check CHECK (singleton)
);

CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  payment_intent_id uuid NOT NULL,
  provider_id text NOT NULL,
  attempt_number integer NOT NULL,
  provider_reference text,
  status text DEFAULT 'created'::text NOT NULL,
  request_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
  response_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
  failure_code text,
  failure_message text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  completed_at timestamp with time zone,
  CONSTRAINT payment_attempts_attempt_number_check CHECK (attempt_number > 0),
  CONSTRAINT payment_attempts_payment_intent_id_attempt_number_key UNIQUE (payment_intent_id, attempt_number),
  CONSTRAINT payment_attempts_payment_intent_id_fkey FOREIGN KEY (payment_intent_id) REFERENCES payment_intents(id) ON DELETE CASCADE,
  CONSTRAINT payment_attempts_pkey PRIMARY KEY (id),
  CONSTRAINT payment_attempts_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES payment_providers(id),
  CONSTRAINT payment_attempts_provider_id_provider_reference_key UNIQUE (provider_id, provider_reference),
  CONSTRAINT payment_attempts_status_check CHECK (status = ANY (ARRAY['created'::text, 'pending'::text, 'processing'::text, 'succeeded'::text, 'failed'::text, 'cancelled'::text, 'expired'::text]))
);

CREATE TABLE IF NOT EXISTS public.payment_idempotency_keys (
  user_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_hash text NOT NULL,
  payment_intent_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  expires_at timestamp with time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
  CONSTRAINT payment_idempotency_keys_payment_intent_id_fkey FOREIGN KEY (payment_intent_id) REFERENCES payment_intents(id),
  CONSTRAINT payment_idempotency_keys_pkey PRIMARY KEY (user_id, idempotency_key),
  CONSTRAINT payment_idempotency_keys_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS private.p2p_beneficiary_application_private (
  application_id uuid NOT NULL,
  user_id uuid NOT NULL,
  identity_document_type text NOT NULL,
  identity_document_number text NOT NULL,
  identity_document_expiry date,
  identity_document_path text NOT NULL,
  payout_channel text NOT NULL,
  bank_name text,
  payout_identifier text NOT NULL,
  payout_account_holder text NOT NULL,
  bank_proof_path text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  public_payment_note text,
  CONSTRAINT p2p_application_public_payment_note_length CHECK (public_payment_note IS NULL OR length(public_payment_note) <= 500),
  CONSTRAINT p2p_beneficiary_application_priv_identity_document_number_check CHECK (length(identity_document_number) >= 5 AND length(identity_document_number) <= 80),
  CONSTRAINT p2p_beneficiary_application_privat_identity_document_type_check CHECK (identity_document_type = ANY (ARRAY['bi'::text, 'passport'::text])),
  CONSTRAINT p2p_beneficiary_application_private_application_id_fkey FOREIGN KEY (application_id) REFERENCES p2p_beneficiary_applications(id) ON DELETE CASCADE,
  CONSTRAINT p2p_beneficiary_application_private_bank_name_required CHECK (bank_name IS NOT NULL AND length(btrim(bank_name)) >= 2 AND length(btrim(bank_name)) <= 120),
  CONSTRAINT p2p_beneficiary_application_private_check CHECK (identity_document_path ~~ (((user_id::text || '/'::text) || application_id::text) || '/%'::text)),
  CONSTRAINT p2p_beneficiary_application_private_check1 CHECK (bank_proof_path ~~ (((user_id::text || '/'::text) || application_id::text) || '/%'::text)),
  CONSTRAINT p2p_beneficiary_application_private_payout_account_holder_check CHECK (length(payout_account_holder) >= 2 AND length(payout_account_holder) <= 160),
  CONSTRAINT p2p_beneficiary_application_private_payout_channel_check CHECK (payout_channel = 'bank_transfer'::text),
  CONSTRAINT p2p_beneficiary_application_private_payout_identifier_check CHECK (length(payout_identifier) >= 4 AND length(payout_identifier) <= 160),
  CONSTRAINT p2p_beneficiary_application_private_pkey PRIMARY KEY (application_id),
  CONSTRAINT p2p_beneficiary_application_private_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.green_points (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  province text NOT NULL,
  municipality text NOT NULL,
  address text NOT NULL,
  phone text,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  location_lat double precision,
  location_lng double precision,
  CONSTRAINT green_points_location_pair_check CHECK (location_lat IS NULL AND location_lng IS NULL OR location_lat IS NOT NULL AND location_lng IS NOT NULL AND location_lat >= '-90'::integer::double precision AND location_lat <= 90::double precision AND location_lng >= '-180'::integer::double precision AND location_lng <= 180::double precision),
  CONSTRAINT green_points_name_check CHECK (char_length(TRIM(BOTH FROM name)) >= 2 AND char_length(TRIM(BOTH FROM name)) <= 120),
  CONSTRAINT green_points_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.green_point_products (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  point_id uuid NOT NULL,
  product_name text NOT NULL,
  description text,
  unit text DEFAULT 'kg'::text NOT NULL,
  price numeric(12,2) NOT NULL,
  market_price numeric(12,2) NOT NULL,
  stock_quantity numeric(12,2) DEFAULT 0 NOT NULL,
  is_available boolean DEFAULT true NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  image_url text,
  CONSTRAINT green_point_products_check CHECK (market_price > price),
  CONSTRAINT green_point_products_pkey PRIMARY KEY (id),
  CONSTRAINT green_point_products_point_id_fkey FOREIGN KEY (point_id) REFERENCES green_points(id) ON DELETE CASCADE,
  CONSTRAINT green_point_products_price_check CHECK (price > 0::numeric),
  CONSTRAINT green_point_products_product_name_check CHECK (char_length(TRIM(BOTH FROM product_name)) >= 2 AND char_length(TRIM(BOTH FROM product_name)) <= 120),
  CONSTRAINT green_point_products_stock_quantity_check CHECK (stock_quantity >= 0::numeric)
);

CREATE TABLE IF NOT EXISTS public.green_point_orders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  buyer_id uuid NOT NULL,
  point_id uuid NOT NULL,
  pickup_date date NOT NULL,
  payment_method text DEFAULT 'pay_at_pickup'::text NOT NULL,
  status text DEFAULT 'reserved'::text NOT NULL,
  total_amount numeric(12,2) NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT green_point_orders_buyer_id_fkey FOREIGN KEY (buyer_id) REFERENCES auth.users(id) ON DELETE RESTRICT,
  CONSTRAINT green_point_orders_payment_method_check CHECK (payment_method = 'pay_at_pickup'::text),
  CONSTRAINT green_point_orders_pkey PRIMARY KEY (id),
  CONSTRAINT green_point_orders_point_id_fkey FOREIGN KEY (point_id) REFERENCES green_points(id) ON DELETE RESTRICT,
  CONSTRAINT green_point_orders_status_check CHECK (status = ANY (ARRAY['reserved'::text, 'confirmed'::text, 'ready'::text, 'picked_up'::text, 'cancelled'::text])),
  CONSTRAINT green_point_orders_total_amount_check CHECK (total_amount > 0::numeric)
);

CREATE TABLE IF NOT EXISTS public.green_point_order_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  product_name text NOT NULL,
  unit text NOT NULL,
  quantity numeric(12,2) NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  subtotal numeric(12,2) NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT green_point_order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES green_point_orders(id) ON DELETE CASCADE,
  CONSTRAINT green_point_order_items_pkey PRIMARY KEY (id),
  CONSTRAINT green_point_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES green_point_products(id) ON DELETE RESTRICT,
  CONSTRAINT green_point_order_items_quantity_check CHECK (quantity > 0::numeric),
  CONSTRAINT green_point_order_items_subtotal_check CHECK (subtotal > 0::numeric),
  CONSTRAINT green_point_order_items_unit_price_check CHECK (unit_price > 0::numeric)
);

CREATE TABLE IF NOT EXISTS public.user_connections (
  viewer_id uuid NOT NULL,
  connected_user_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT user_connections_connected_user_id_fkey FOREIGN KEY (connected_user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT user_connections_not_self CHECK (viewer_id <> connected_user_id),
  CONSTRAINT user_connections_pkey PRIMARY KEY (viewer_id, connected_user_id),
  CONSTRAINT user_connections_viewer_id_fkey FOREIGN KEY (viewer_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

-- Restore auth-provider metadata columns required by the production auth sync trigger.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS auth_provider text,
  ADD COLUMN IF NOT EXISTS email_provider text;

-- Restore verified indexes.
CREATE UNIQUE INDEX IF NOT EXISTS p2p_beneficiary_application_private_pkey ON private.p2p_beneficiary_application_private USING btree (application_id);
CREATE INDEX IF NOT EXISTS api_rate_limits_updated_at_idx ON public.api_rate_limits USING btree (updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS api_rate_limits_pkey ON public.api_rate_limits USING btree (bucket_key);
CREATE UNIQUE INDEX IF NOT EXISTS freight_pricing_settings_pkey ON public.freight_pricing_settings USING btree (id);
CREATE UNIQUE INDEX IF NOT EXISTS green_point_order_items_pkey ON public.green_point_order_items USING btree (id);
CREATE INDEX IF NOT EXISTS green_point_orders_buyer_created_idx ON public.green_point_orders USING btree (buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS green_point_orders_point_pickup_idx ON public.green_point_orders USING btree (point_id, pickup_date, status);
CREATE UNIQUE INDEX IF NOT EXISTS green_point_orders_pkey ON public.green_point_orders USING btree (id);
CREATE INDEX IF NOT EXISTS green_point_products_available_idx ON public.green_point_products USING btree (point_id, product_name) WHERE (is_available AND (stock_quantity > (0)::numeric));
CREATE UNIQUE INDEX IF NOT EXISTS green_point_products_pkey ON public.green_point_products USING btree (id);
CREATE UNIQUE INDEX IF NOT EXISTS green_points_pkey ON public.green_points USING btree (id);
CREATE UNIQUE INDEX IF NOT EXISTS map_geocoding_cache_pkey ON public.map_geocoding_cache USING btree (query_key);
CREATE UNIQUE INDEX IF NOT EXISTS map_geocoding_state_pkey ON public.map_geocoding_state USING btree (singleton);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_intent ON public.payment_attempts USING btree (payment_intent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_status ON public.payment_attempts USING btree (status);
CREATE UNIQUE INDEX IF NOT EXISTS payment_attempts_payment_intent_id_attempt_number_key ON public.payment_attempts USING btree (payment_intent_id, attempt_number);
CREATE UNIQUE INDEX IF NOT EXISTS payment_attempts_pkey ON public.payment_attempts USING btree (id);
CREATE UNIQUE INDEX IF NOT EXISTS payment_attempts_provider_id_provider_reference_key ON public.payment_attempts USING btree (provider_id, provider_reference);
CREATE INDEX IF NOT EXISTS idx_payment_idempotency_expiry ON public.payment_idempotency_keys USING btree (expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS payment_idempotency_keys_pkey ON public.payment_idempotency_keys USING btree (user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS user_connections_connected_user_idx ON public.user_connections USING btree (connected_user_id, viewer_id);
CREATE UNIQUE INDEX IF NOT EXISTS user_connections_pkey ON public.user_connections USING btree (viewer_id, connected_user_id);
CREATE INDEX IF NOT EXISTS account_recovery_codes_user_idx ON security.account_recovery_codes USING btree (user_id, used_at, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS account_recovery_codes_code_hash_key ON security.account_recovery_codes USING btree (code_hash);
CREATE UNIQUE INDEX IF NOT EXISTS account_recovery_codes_pkey ON security.account_recovery_codes USING btree (id);
CREATE INDEX IF NOT EXISTS firewall_blocks_expires_idx ON security.firewall_blocks USING btree (expires_at);
CREATE INDEX IF NOT EXISTS firewall_blocks_identifier_idx ON security.firewall_blocks USING btree (identifier, identifier_type);
CREATE UNIQUE INDEX IF NOT EXISTS firewall_blocks_pkey ON security.firewall_blocks USING btree (id);
CREATE INDEX IF NOT EXISTS firewall_events_created_idx ON security.firewall_events USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS firewall_events_identifier_idx ON security.firewall_events USING btree (identifier, created_at DESC);
CREATE INDEX IF NOT EXISTS firewall_events_risk_idx ON security.firewall_events USING btree (risk_score DESC, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS firewall_events_pkey ON security.firewall_events USING btree (id);
CREATE INDEX IF NOT EXISTS login_device_challenges_user_idx ON security.login_device_challenges USING btree (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS login_device_challenges_active_idx ON security.login_device_challenges USING btree (user_id, ip_hash) WHERE (consumed_at IS NULL);
CREATE UNIQUE INDEX IF NOT EXISTS login_device_challenges_pkey ON security.login_device_challenges USING btree (id);
CREATE UNIQUE INDEX IF NOT EXISTS registration_ip_claims_ip_hash_key ON security.registration_ip_claims USING btree (ip_hash);
CREATE UNIQUE INDEX IF NOT EXISTS registration_ip_claims_pkey ON security.registration_ip_claims USING btree (id);
CREATE INDEX IF NOT EXISTS trusted_devices_ip_idx ON security.trusted_devices USING btree (user_id, ip_hash);
CREATE INDEX IF NOT EXISTS trusted_devices_user_idx ON security.trusted_devices USING btree (user_id, last_seen_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS trusted_devices_device_token_hash_key ON security.trusted_devices USING btree (device_token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS trusted_devices_pkey ON security.trusted_devices USING btree (id);
CREATE INDEX IF NOT EXISTS trusted_login_ips_user_idx ON security.trusted_login_ips USING btree (user_id, last_seen_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS trusted_login_ips_pkey ON security.trusted_login_ips USING btree (id);
CREATE UNIQUE INDEX IF NOT EXISTS trusted_login_ips_user_id_ip_hash_key ON security.trusted_login_ips USING btree (user_id, ip_hash);
CREATE UNIQUE INDEX IF NOT EXISTS user_security_pins_pkey ON security.user_security_pins USING btree (user_id);

-- Enable RLS on all reconstructed tables.
ALTER TABLE security.account_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.firewall_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.firewall_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.login_device_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.registration_ip_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.trusted_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.trusted_login_ips ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.user_security_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.freight_pricing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.map_geocoding_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.map_geocoding_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.p2p_beneficiary_application_private ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_point_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_point_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_point_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_connections ENABLE ROW LEVEL SECURITY;

-- Restore policies from the production catalog.
DROP POLICY IF EXISTS "Buyers and admins read green point order items" ON "public"."green_point_order_items";
CREATE POLICY "Buyers and admins read green point order items" ON "public"."green_point_order_items" AS PERMISSIVE FOR SELECT TO "authenticated"
USING ((EXISTS ( SELECT 1
   FROM green_point_orders o
  WHERE ((o.id = green_point_order_items.order_id) AND ((o.buyer_id = ( SELECT auth.uid() AS uid)) OR is_agrilink_admin())))));

DROP POLICY IF EXISTS "Buyers and admins read green point orders" ON "public"."green_point_orders";
CREATE POLICY "Buyers and admins read green point orders" ON "public"."green_point_orders" AS PERMISSIVE FOR SELECT TO "authenticated"
USING (((buyer_id = ( SELECT auth.uid() AS uid)) OR is_agrilink_admin()));

DROP POLICY IF EXISTS "Admins delete green point products" ON "public"."green_point_products";
CREATE POLICY "Admins delete green point products" ON "public"."green_point_products" AS PERMISSIVE FOR DELETE TO "authenticated"
USING (is_agrilink_admin());

DROP POLICY IF EXISTS "Admins insert green point products" ON "public"."green_point_products";
CREATE POLICY "Admins insert green point products" ON "public"."green_point_products" AS PERMISSIVE FOR INSERT TO "authenticated"
WITH CHECK (is_agrilink_admin());

DROP POLICY IF EXISTS "Admins update green point products" ON "public"."green_point_products";
CREATE POLICY "Admins update green point products" ON "public"."green_point_products" AS PERMISSIVE FOR UPDATE TO "authenticated"
USING (is_agrilink_admin())
WITH CHECK (is_agrilink_admin());

DROP POLICY IF EXISTS "Anyone can read available green point products" ON "public"."green_point_products";
CREATE POLICY "Anyone can read available green point products" ON "public"."green_point_products" AS PERMISSIVE FOR SELECT TO "anon", "authenticated"
USING (((is_available AND (EXISTS ( SELECT 1
   FROM green_points gp
  WHERE ((gp.id = green_point_products.point_id) AND gp.is_active)))) OR is_agrilink_admin()));

DROP POLICY IF EXISTS "Admins delete green points" ON "public"."green_points";
CREATE POLICY "Admins delete green points" ON "public"."green_points" AS PERMISSIVE FOR DELETE TO "authenticated"
USING (is_agrilink_admin());

DROP POLICY IF EXISTS "Admins insert green points" ON "public"."green_points";
CREATE POLICY "Admins insert green points" ON "public"."green_points" AS PERMISSIVE FOR INSERT TO "authenticated"
WITH CHECK (is_agrilink_admin());

DROP POLICY IF EXISTS "Admins update green points" ON "public"."green_points";
CREATE POLICY "Admins update green points" ON "public"."green_points" AS PERMISSIVE FOR UPDATE TO "authenticated"
USING (is_agrilink_admin())
WITH CHECK (is_agrilink_admin());

DROP POLICY IF EXISTS "Anyone can read active green points" ON "public"."green_points";
CREATE POLICY "Anyone can read active green points" ON "public"."green_points" AS PERMISSIVE FOR SELECT TO "anon", "authenticated"
USING ((is_active OR is_agrilink_admin()));

DROP POLICY IF EXISTS "payment_attempts_select_own" ON "public"."payment_attempts";
CREATE POLICY "payment_attempts_select_own" ON "public"."payment_attempts" AS PERMISSIVE FOR SELECT TO "authenticated"
USING ((EXISTS ( SELECT 1
   FROM payment_intents pi
  WHERE ((pi.id = payment_attempts.payment_intent_id) AND (pi.user_id = ( SELECT auth.uid() AS uid))))));

DROP POLICY IF EXISTS "payment_idempotency_select_own" ON "public"."payment_idempotency_keys";
CREATE POLICY "payment_idempotency_select_own" ON "public"."payment_idempotency_keys" AS PERMISSIVE FOR SELECT TO "authenticated"
USING ((user_id = ( SELECT auth.uid() AS uid)));

DROP POLICY IF EXISTS "Users can connect themselves" ON "public"."user_connections";
CREATE POLICY "Users can connect themselves" ON "public"."user_connections" AS PERMISSIVE FOR INSERT TO "authenticated"
WITH CHECK ((viewer_id = ( SELECT auth.uid() AS uid)));

DROP POLICY IF EXISTS "Users can read their own connections" ON "public"."user_connections";
CREATE POLICY "Users can read their own connections" ON "public"."user_connections" AS PERMISSIVE FOR SELECT TO "authenticated"
USING ((viewer_id = ( SELECT auth.uid() AS uid)));

DROP POLICY IF EXISTS "Users can remove their own connections" ON "public"."user_connections";
CREATE POLICY "Users can remove their own connections" ON "public"."user_connections" AS PERMISSIVE FOR DELETE TO "authenticated"
USING ((viewer_id = ( SELECT auth.uid() AS uid)));

-- Restore schema and table ACLs.
REVOKE ALL ON SCHEMA security FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA security TO service_role;
GRANT USAGE ON SCHEMA private TO service_role;
ALTER TABLE security.account_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.firewall_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.firewall_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.login_device_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.registration_ip_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.trusted_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.trusted_login_ips ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.user_security_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.freight_pricing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.map_geocoding_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.map_geocoding_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.p2p_beneficiary_application_private ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_point_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_point_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_point_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE security.account_recovery_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE security.account_recovery_codes TO service_role;
REVOKE ALL ON TABLE security.firewall_blocks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE security.firewall_blocks TO service_role;
REVOKE ALL ON TABLE security.firewall_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE security.firewall_events TO service_role;
REVOKE ALL ON TABLE security.login_device_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE security.login_device_challenges TO service_role;
REVOKE ALL ON TABLE security.registration_ip_claims FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE security.registration_ip_claims TO service_role;
REVOKE ALL ON TABLE security.trusted_devices FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE security.trusted_devices TO service_role;
REVOKE ALL ON TABLE security.trusted_login_ips FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE security.trusted_login_ips TO service_role;
REVOKE ALL ON TABLE security.user_security_pins FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE security.user_security_pins TO service_role;
REVOKE ALL ON TABLE public.api_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.api_rate_limits TO service_role;
REVOKE ALL ON TABLE public.freight_pricing_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.freight_pricing_settings TO service_role;
REVOKE ALL ON TABLE public.map_geocoding_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.map_geocoding_cache TO service_role;
REVOKE ALL ON TABLE public.map_geocoding_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.map_geocoding_state TO service_role;
REVOKE ALL ON TABLE private.p2p_beneficiary_application_private FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE private.p2p_beneficiary_application_private TO service_role;
REVOKE ALL ON TABLE public.payment_attempts, public.payment_idempotency_keys FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.payment_attempts, public.payment_idempotency_keys TO authenticated, service_role;
REVOKE ALL ON TABLE public.green_points, public.green_point_products FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.green_points, public.green_point_products TO anon;
GRANT ALL ON TABLE public.green_points, public.green_point_products TO authenticated, service_role;
REVOKE ALL ON TABLE public.green_point_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.green_point_orders TO authenticated;
GRANT ALL ON TABLE public.green_point_orders TO service_role;
REVOKE ALL ON TABLE public.green_point_order_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.green_point_order_items TO authenticated;
GRANT ALL ON TABLE public.green_point_order_items TO service_role;
REVOKE ALL ON TABLE public.user_connections FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.user_connections TO authenticated;
GRANT ALL ON TABLE public.user_connections TO service_role;

-- Restore verified function bodies and role grants.
CREATE OR REPLACE FUNCTION security.consume(p_bucket_key text, p_window_seconds integer, p_max_requests integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'security', 'pg_temp'
AS $function$
declare
  v_count integer;
begin
  if p_bucket_key is null or length(p_bucket_key) = 0 or length(p_bucket_key) > 512
     or p_window_seconds not between 1 and 86400
     or p_max_requests not between 1 and 10000 then
    return false;
  end if;

  insert into public.api_rate_limits(bucket_key)
  values (p_bucket_key)
  on conflict (bucket_key) do nothing;

  select request_count into v_count
  from public.api_rate_limits
  where bucket_key = p_bucket_key
  for update;

  if v_count is null then
    return false;
  end if;

  if exists (
    select 1 from public.api_rate_limits
    where bucket_key = p_bucket_key
      and window_started <= now() - make_interval(secs => p_window_seconds)
  ) then
    update public.api_rate_limits
    set window_started = now(), request_count = 1, updated_at = now()
    where bucket_key = p_bucket_key;
    return true;
  end if;

  if v_count >= p_max_requests then
    return false;
  end if;

  update public.api_rate_limits
  set request_count = request_count + 1, updated_at = now()
  where bucket_key = p_bucket_key;

  return true;
end;
$function$;
REVOKE ALL ON FUNCTION security.consume(text,integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION security.consume(text,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION security.consume_recovery_code(p_user_id uuid, p_code_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'security', 'pg_temp'
AS $function$
declare
  v_id uuid;
begin
  select id into v_id
  from security.account_recovery_codes
  where user_id = p_user_id
    and code_hash = p_code_hash
    and used_at is null
    and (expires_at is null or expires_at > now())
  order by created_at
  limit 1
  for update;

  if v_id is null then
    return false;
  end if;

  update security.account_recovery_codes
  set used_at = now()
  where id = v_id;

  return true;
end;
$function$;
REVOKE ALL ON FUNCTION security.consume_recovery_code(uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION security.consume_recovery_code(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION security.consume_registration_ip(p_ip_hash text, p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'security', 'pg_temp'
AS $function$
begin
  if exists (
    select 1 from security.registration_ip_claims
    where ip_hash = p_ip_hash and expires_at > now()
  ) then
    return false;
  end if;

  insert into security.registration_ip_claims(ip_hash, registered_user_id, expires_at)
  values (p_ip_hash, p_user_id, now() + interval '24 hours')
  on conflict (ip_hash) do update
    set registered_user_id = excluded.registered_user_id,
        created_at = now(),
        expires_at = excluded.expires_at;

  return true;
end;
$function$;
REVOKE ALL ON FUNCTION security.consume_registration_ip(text,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION security.consume_registration_ip(text,uuid) TO service_role;

CREATE OR REPLACE FUNCTION security.firewall_security_policy(p_user_id uuid, p_ip_hash text, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'security', 'pg_temp'
AS $function$
declare
  v_trusted boolean;
begin
  select exists(
    select 1
    from security.trusted_login_ips
    where user_id = p_user_id
      and ip_hash = p_ip_hash
  ) into v_trusted;

  return jsonb_build_object(
    'allow_password_only', v_trusted,
    'require_second_factor', not v_trusted,
    'allowed_methods',
      case when v_trusted
        then jsonb_build_array('password')
        else jsonb_build_array('email_otp','security_pin')
      end,
    'action', p_action
  );
end;
$function$;
REVOKE ALL ON FUNCTION security.firewall_security_policy(uuid,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION security.firewall_security_policy(uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION security.is_blocked(p_identifier text, p_identifier_type text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'security', 'pg_temp'
AS $function$
  select exists (
    select 1
    from security.firewall_blocks
    where identifier = p_identifier
      and identifier_type = p_identifier_type
      and (expires_at is null or expires_at > now())
  );
$function$;
REVOKE ALL ON FUNCTION security.is_blocked(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION security.is_blocked(text,text) TO service_role;

CREATE OR REPLACE FUNCTION security.record_event(p_identifier text, p_identifier_type text, p_user_id uuid, p_action text, p_route text, p_method text, p_status_code integer, p_risk_score integer, p_reason text, p_user_agent text, p_metadata jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'security', 'pg_temp'
AS $function$
begin
  insert into security.firewall_events(
    identifier, identifier_type, user_id, action, route, method,
    status_code, risk_score, reason, user_agent, metadata
  ) values (
    left(p_identifier, 512), p_identifier_type, p_user_id,
    left(p_action, 100), left(p_route, 500), left(p_method, 20),
    p_status_code, greatest(0, least(coalesce(p_risk_score, 0), 100)),
    left(p_reason, 500), left(p_user_agent, 1000),
    coalesce(p_metadata, '{}'::jsonb)
  );
end;
$function$;
REVOKE ALL ON FUNCTION security.record_event(text,text,uuid,text,text,text,integer,integer,text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION security.record_event(text,text,uuid,text,text,text,integer,integer,text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION private.guard_p2p_beneficiary_kyc()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.lock_identity_verification_user(new.user_id);

  if new.status = 'active'
     and private.latest_identity_verification_status(new.user_id) is distinct from 'verified'
  then
    raise exception 'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR'
      using errcode = '23514';
  end if;

  if new.availability_status = 'online'
     and not exists (
       select 1
       from public.p2p_beneficiary_accounts a
       where a.beneficiary_id = new.id
         and a.active is true
         and a.verified_at is not null
     )
  then
    raise exception 'VERIFIED_BANK_ACCOUNT_REQUIRED_FOR_P2P_AVAILABILITY'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;
REVOKE ALL ON FUNCTION private.guard_p2p_beneficiary_kyc() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.stage_p2p_application_payout_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_data private.p2p_beneficiary_application_private%rowtype;
DECLARE v_instructions text;
BEGIN
  IF NEW.application_id IS NULL OR NEW.approved_at IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_data FROM private.p2p_beneficiary_application_private d
  WHERE d.application_id=NEW.application_id AND d.user_id=NEW.user_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  v_instructions := concat_ws(E'\n',
    CASE WHEN nullif(btrim(v_data.bank_name),'') IS NOT NULL THEN 'Instituição: '||btrim(v_data.bank_name) END,
    CASE WHEN nullif(btrim(v_data.public_payment_note),'') IS NOT NULL
      THEN 'Observação do operador: '||btrim(v_data.public_payment_note) END
  );
  IF NOT EXISTS(SELECT 1 FROM public.p2p_beneficiary_accounts a
    WHERE a.beneficiary_id=NEW.id AND a.channel=v_data.payout_channel
      AND a.account_identifier=v_data.payout_identifier) THEN
    INSERT INTO public.p2p_beneficiary_accounts(
      beneficiary_id,channel,account_identifier,account_holder,currency,instructions,
      max_amount,active,verified_at,verified_by
    ) VALUES (
      NEW.id,v_data.payout_channel,v_data.payout_identifier,v_data.payout_account_holder,
      'AOA',nullif(v_instructions,''),0,false,NULL,NULL
    );
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.stage_p2p_application_payout_account() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_get_p2p_application_private_data(p_application_id uuid)
 RETURNS TABLE(application_id uuid, user_id uuid, identity_document_type text, identity_document_number text, identity_document_expiry date, identity_document_path text, payout_channel text, bank_name text, payout_identifier text, payout_account_holder text, bank_proof_path text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF auth.uid() IS NULL OR NOT(public.is_root_admin(auth.uid()) OR public.has_admin_permission(auth.uid(),'manage_payments'::public.admin_permission)) THEN RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT d.application_id,d.user_id,d.identity_document_type,d.identity_document_number,d.identity_document_expiry,d.identity_document_path,d.payout_channel,d.bank_name,d.payout_identifier,d.payout_account_holder,d.bank_proof_path FROM private.p2p_beneficiary_application_private d WHERE d.application_id=p_application_id;
 INSERT INTO public.p2p_audit_logs(actor_id,action,metadata) VALUES(auth.uid(),'beneficiary.application.private_data_viewed',jsonb_build_object('application_id',p_application_id));
END;
$function$;
REVOKE ALL ON FUNCTION admin_get_p2p_application_private_data(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION admin_get_p2p_application_private_data(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_p2p_application_private_data(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_map_geocoding_request(p_query_key text)
 RETURNS TABLE(cached_results jsonb, request_allowed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_results jsonb;
  v_claimed boolean;
BEGIN
  DELETE FROM public.map_geocoding_cache
  WHERE query_key = p_query_key
    AND cached_at < now() - interval '30 days';

  SELECT cache.results
  INTO v_results
  FROM public.map_geocoding_cache AS cache
  WHERE cache.query_key = p_query_key
    AND cache.cached_at >= now() - interval '30 days';

  IF FOUND THEN
    RETURN QUERY SELECT v_results, false;
    RETURN;
  END IF;

  UPDATE public.map_geocoding_state
  SET last_requested_at = clock_timestamp()
  WHERE singleton = true
    AND (
      last_requested_at IS NULL
      OR last_requested_at <= clock_timestamp() - interval '1 second'
    );
  v_claimed := FOUND;

  RETURN QUERY SELECT NULL::jsonb, v_claimed;
END;
$function$;
REVOKE ALL ON FUNCTION claim_map_geocoding_request(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION claim_map_geocoding_request(text) TO service_role;

CREATE OR REPLACE FUNCTION public.classify_email_provider(p_email text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE lower(split_part(COALESCE(p_email, ''), '@', 2))
    WHEN 'gmail.com' THEN 'google'
    WHEN 'googlemail.com' THEN 'google'
    WHEN 'icloud.com' THEN 'icloud'
    WHEN 'me.com' THEN 'icloud'
    WHEN 'mac.com' THEN 'icloud'
    WHEN 'outlook.com' THEN 'microsoft'
    WHEN 'hotmail.com' THEN 'microsoft'
    WHEN 'hotmail.co.uk' THEN 'microsoft'
    WHEN 'live.com' THEN 'microsoft'
    WHEN 'msn.com' THEN 'microsoft'
    ELSE 'other'
  END;
$function$;
REVOKE ALL ON FUNCTION classify_email_provider(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION classify_email_provider(text) TO service_role;

CREATE OR REPLACE FUNCTION public.consume_api_rate_limit(p_bucket_key text, p_window_seconds integer, p_max_requests integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  current_bucket public.api_rate_limits;
BEGIN
  IF length(p_bucket_key) = 0 OR length(p_bucket_key) > 512
     OR p_window_seconds < 1 OR p_window_seconds > 86400
     OR p_max_requests < 1 OR p_max_requests > 1000 THEN
    RETURN false;
  END IF;

  INSERT INTO public.api_rate_limits (bucket_key)
  VALUES (p_bucket_key)
  ON CONFLICT (bucket_key) DO NOTHING;

  SELECT * INTO current_bucket
  FROM public.api_rate_limits
  WHERE bucket_key = p_bucket_key
  FOR UPDATE;

  IF current_bucket.window_started <= now() - make_interval(secs => p_window_seconds) THEN
    UPDATE public.api_rate_limits
    SET window_started = now(), request_count = 1, updated_at = now()
    WHERE bucket_key = p_bucket_key;
    RETURN true;
  END IF;

  IF current_bucket.request_count >= p_max_requests THEN
    RETURN false;
  END IF;

  UPDATE public.api_rate_limits
  SET request_count = request_count + 1, updated_at = now()
  WHERE bucket_key = p_bucket_key;
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION consume_api_rate_limit(text,integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION consume_api_rate_limit(text,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.create_green_point_order(p_point_id uuid, p_product_id uuid, p_quantity numeric, p_pickup_date date)
 RETURNS green_point_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := auth.uid();
  selected_product public.green_point_products%rowtype;
  created_order public.green_point_orders%rowtype;
  angola_today date := (now() at time zone 'Africa/Luanda')::date;
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero';
  end if;
  if p_pickup_date is null or p_pickup_date not in (angola_today, angola_today + 1) then
    raise exception 'Pickup must be today or tomorrow';
  end if;
  if not exists (
    select 1 from public.green_points gp
    where gp.id = p_point_id and gp.is_active
  ) then
    raise exception 'Green point is not available';
  end if;

  select * into selected_product
  from public.green_point_products gpp
  where gpp.id = p_product_id
    and gpp.point_id = p_point_id
    and gpp.is_available
  for update;

  if not found then
    raise exception 'Product is not available at this green point';
  end if;
  if selected_product.stock_quantity < p_quantity then
    raise exception 'Insufficient stock';
  end if;

  insert into public.green_point_orders (
    buyer_id, point_id, pickup_date, total_amount
  )
  values (
    actor_id, p_point_id, p_pickup_date, selected_product.price * p_quantity
  )
  returning * into created_order;

  insert into public.green_point_order_items (
    order_id, product_id, product_name, unit, quantity, unit_price, subtotal
  )
  values (
    created_order.id, selected_product.id, selected_product.product_name,
    selected_product.unit, p_quantity, selected_product.price,
    selected_product.price * p_quantity
  );

  update public.green_point_products
  set stock_quantity = stock_quantity - p_quantity,
      updated_at = now()
  where id = selected_product.id;

  return created_order;
end;
$function$;
REVOKE ALL ON FUNCTION create_green_point_order(uuid,uuid,numeric,date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION create_green_point_order(uuid,uuid,numeric,date) TO authenticated;
GRANT EXECUTE ON FUNCTION create_green_point_order(uuid,uuid,numeric,date) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_p2p_beneficiary_compliance_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status = 'active' THEN
    IF TG_OP = 'INSERT' THEN
      IF NOT public.is_p2p_beneficiary_onboarding_enabled() THEN
        RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
      END IF;
    ELSIF OLD.status IS DISTINCT FROM 'active'
      AND NOT public.is_p2p_beneficiary_onboarding_enabled() THEN
      RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION enforce_p2p_beneficiary_compliance_gate() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION enforce_p2p_beneficiary_compliance_gate() TO service_role;

CREATE OR REPLACE FUNCTION public.firewall_consume(p_bucket_key text, p_window_seconds integer, p_max_requests integer)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'security', 'pg_temp'
AS $function$ select security.consume(p_bucket_key, p_window_seconds, p_max_requests) $function$;
REVOKE ALL ON FUNCTION firewall_consume(text,integer,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION firewall_consume(text,integer,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.firewall_is_blocked(p_identifier text, p_identifier_type text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'security', 'pg_temp'
AS $function$ select security.is_blocked(p_identifier, p_identifier_type) $function$;
REVOKE ALL ON FUNCTION firewall_is_blocked(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION firewall_is_blocked(text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.firewall_record_event(p_identifier text, p_identifier_type text, p_user_id uuid, p_action text, p_route text, p_method text, p_status_code integer, p_risk_score integer, p_reason text, p_user_agent text, p_metadata jsonb)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'security', 'pg_temp'
AS $function$ select security.record_event(p_identifier,p_identifier_type,p_user_id,p_action,p_route,p_method,p_status_code,p_risk_score,p_reason,p_user_agent,p_metadata) $function$;
REVOKE ALL ON FUNCTION firewall_record_event(text,text,uuid,text,text,text,integer,integer,text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION firewall_record_event(text,text,uuid,text,text,text,integer,integer,text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.get_active_p2p_payment_institutions()
 RETURNS TABLE(code text, name text, institution_type text, channel text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT i.code, i.name, i.institution_type,
    CASE
      WHEN i.institution_type = 'bank' THEN 'bank_transfer'
      WHEN i.code = 'UNITEL_MONEY' THEN 'unitel_money'
      WHEN i.code = 'AFRIMONEY' THEN 'afrimoney'
      WHEN i.code = 'MULTICAIXA_EXPRESS' THEN 'multicaixa_express'
      WHEN i.code = 'PAYPAY' THEN 'paypay'
      WHEN i.code = 'REDOTPAY' THEN 'redotpay'
      ELSE NULL
    END AS channel
  FROM public.payment_institutions i
  WHERE i.active IS TRUE AND i.archived_at IS NULL
    AND (i.institution_type = 'bank' OR i.code IN (
      'UNITEL_MONEY','AFRIMONEY','MULTICAIXA_EXPRESS','PAYPAY','REDOTPAY'
    ))
  ORDER BY i.sort_order, i.name;
$function$;
REVOKE ALL ON FUNCTION get_active_p2p_payment_institutions() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION get_active_p2p_payment_institutions() TO authenticated;
GRANT EXECUTE ON FUNCTION get_active_p2p_payment_institutions() TO service_role;

CREATE OR REPLACE FUNCTION public.get_freight_pricing_settings()
 RETURNS TABLE(rate_per_km_per_100kg numeric, updated_at timestamp with time zone, base_fare_kz numeric, rate_per_km_kz numeric, rate_per_100kg_kz numeric, category_multipliers jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
    OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only an administrator can read freight pricing settings'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    settings.rate_per_km_per_100kg,
    settings.updated_at,
    settings.base_fare_kz,
    settings.rate_per_km_kz,
    settings.rate_per_100kg_kz,
    settings.category_multipliers
  FROM public.freight_pricing_settings AS settings
  WHERE settings.id = TRUE;
END;
$function$;
REVOKE ALL ON FUNCTION get_freight_pricing_settings() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION get_freight_pricing_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION get_freight_pricing_settings() TO service_role;

CREATE OR REPLACE FUNCTION public.get_user_connection_count(p_user_id uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select count(*)
  from public.user_connections
  where viewer_id = p_user_id
    and auth.uid() is not null;
$function$;
REVOKE ALL ON FUNCTION get_user_connection_count(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION get_user_connection_count(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION get_user_connection_count(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_type text;
  v_full_name text;
  v_referred_by_agent_code text;
  v_referred_by_agent_id uuid;
  v_load_capacity_kg numeric;
BEGIN
  v_user_type := NULLIF(NEW.raw_user_meta_data->>'user_type', '');
  v_full_name := COALESCE(
    NULLIF(NEW.raw_user_meta_data->>'full_name', ''),
    NULLIF(NEW.raw_user_meta_data->>'name', ''),
    split_part(NEW.email, '@', 1)
  );

  -- Only accept a referral code; never trust a UUID supplied in user metadata.
  v_referred_by_agent_code := upper(NULLIF(btrim(NEW.raw_user_meta_data->>'referred_by_agent_code'), ''));
  IF v_referred_by_agent_code IS NOT NULL THEN
    SELECT id INTO v_referred_by_agent_id
    FROM public.users
    WHERE user_type = 'agente'
      AND agent_code = v_referred_by_agent_code
    LIMIT 1;
  END IF;

  BEGIN
    v_load_capacity_kg := NULLIF(NEW.raw_user_meta_data->>'load_capacity_kg', '')::numeric;
  EXCEPTION WHEN invalid_text_representation THEN
    v_load_capacity_kg := NULL;
  END;

  BEGIN
    INSERT INTO public.users (
      id, email, phone, full_name, identity_document,
      user_type, province_id, municipality_id,
      referred_by_agent_id, email_verified, phone_verified, avatar_url,
      load_capacity_kg, updated_at
    )
    VALUES (
      NEW.id,
      NEW.email,
      NULLIF(NEW.raw_user_meta_data->>'phone', ''),
      v_full_name,
      NULLIF(NEW.raw_user_meta_data->>'identity_document', ''),
      CASE
        WHEN v_user_type IN ('agricultor', 'comprador', 'agente', 'motorista')
          THEN v_user_type::user_type_enum
        ELSE NULL
      END,
      NULLIF(NEW.raw_user_meta_data->>'province_id', ''),
      NULLIF(NEW.raw_user_meta_data->>'municipality_id', ''),
      v_referred_by_agent_id,
      NEW.email_confirmed_at IS NOT NULL,
      false,
      COALESCE(NULLIF(NEW.raw_user_meta_data->>'avatar_url', ''), NULLIF(NEW.raw_user_meta_data->>'picture', '')),
      v_load_capacity_kg,
      NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
      email = EXCLUDED.email,
      email_verified = public.users.email_verified OR EXCLUDED.email_verified,
      updated_at = NOW();
  END;

  BEGIN
    INSERT INTO public.audit_logs (event_type, user_email, user_id, user_type, details, action)
    VALUES (
      'USER_CREATED',
      NEW.email,
      NEW.id,
      v_user_type,
      jsonb_build_object(
        'signup_method', NEW.raw_app_meta_data->>'provider',
        'created_at', NEW.created_at,
        'oauth_email_verified', NEW.email_confirmed_at IS NOT NULL
      ),
      'USER_CREATED'
    )
    ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Could not write signup audit log for %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION handle_new_user() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION handle_new_user() TO service_role;

CREATE OR REPLACE FUNCTION public.prevent_reactivation_of_banned_p2p_beneficiary()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'active'
     and old.status is distinct from new.status
     and exists (
       select 1
       from public.p2p_beneficiary_controls control
       where control.beneficiary_id = old.id
         and control.status = 'banned'
     ) then
    raise exception 'P2P_BENEFICIARY_BANNED'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;
REVOKE ALL ON FUNCTION prevent_reactivation_of_banned_p2p_beneficiary() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION prevent_reactivation_of_banned_p2p_beneficiary() TO service_role;

CREATE OR REPLACE FUNCTION public.set_freight_pricing_model(p_base_fare_kz numeric, p_rate_per_km_kz numeric, p_rate_per_100kg_kz numeric, p_category_multipliers jsonb)
 RETURNS TABLE(base_fare_kz numeric, rate_per_km_kz numeric, rate_per_100kg_kz numeric, category_multipliers jsonb, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor_id UUID := auth.uid();
  v_category_key TEXT;
  v_multiplier NUMERIC;
  v_allowed_categories TEXT[] := ARRAY[
    'frutas', 'citrus', 'legumes', 'verduras', 'cereais', 'tempero',
    'pescado', 'carnes', 'ovos', 'paes', 'lacteos', 'bebidas'
  ];
BEGIN
  IF v_actor_id IS NULL
    OR NOT public.has_role(v_actor_id, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only an administrator can change the freight pricing model'
      USING ERRCODE = '42501';
  END IF;

  IF p_base_fare_kz IS NULL OR p_base_fare_kz < 0 OR p_base_fare_kz > 1000000000000
    OR p_rate_per_km_kz IS NULL OR p_rate_per_km_kz < 0.01 OR p_rate_per_km_kz > 1000000000
    OR p_rate_per_100kg_kz IS NULL OR p_rate_per_100kg_kz < 0
    OR p_rate_per_100kg_kz > 1000000000000
    OR p_base_fare_kz::TEXT IN ('NaN', 'Infinity', '-Infinity')
    OR p_rate_per_km_kz::TEXT IN ('NaN', 'Infinity', '-Infinity')
    OR p_rate_per_100kg_kz::TEXT IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'Enter valid non-negative base and weight rates and a positive per-kilometre rate'
      USING ERRCODE = '22023';
  END IF;

  IF p_category_multipliers IS NULL OR jsonb_typeof(p_category_multipliers) <> 'object' THEN
    RAISE EXCEPTION 'Category multipliers must be supplied as a JSON object'
      USING ERRCODE = '22023';
  END IF;

  FOR v_category_key IN SELECT jsonb_object_keys(p_category_multipliers)
  LOOP
    IF NOT (v_category_key = ANY(v_allowed_categories)) THEN
      RAISE EXCEPTION 'Unsupported freight category: %', v_category_key
        USING ERRCODE = '22023';
    END IF;

    IF jsonb_typeof(p_category_multipliers -> v_category_key) <> 'number' THEN
      RAISE EXCEPTION 'Category multiplier for % must be numeric', v_category_key
        USING ERRCODE = '22023';
    END IF;

    v_multiplier := (p_category_multipliers ->> v_category_key)::NUMERIC;
    IF v_multiplier < 0.25 OR v_multiplier > 5 THEN
      RAISE EXCEPTION 'Category multiplier for % must be between 0.25 and 5', v_category_key
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_allowed_categories) AS category_key
    WHERE NOT (p_category_multipliers ? category_key)
  ) THEN
    RAISE EXCEPTION 'A multiplier is required for every product category'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  UPDATE public.freight_pricing_settings AS settings
  SET base_fare_kz = p_base_fare_kz,
      rate_per_km_kz = p_rate_per_km_kz,
      rate_per_100kg_kz = p_rate_per_100kg_kz,
      category_multipliers = p_category_multipliers,
      updated_at = NOW(),
      updated_by = v_actor_id
  WHERE settings.id = TRUE
  RETURNING
    settings.base_fare_kz,
    settings.rate_per_km_kz,
    settings.rate_per_100kg_kz,
    settings.category_multipliers,
    settings.updated_at;
END;
$function$;
REVOKE ALL ON FUNCTION set_freight_pricing_model(numeric,numeric,numeric,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION set_freight_pricing_model(numeric,numeric,numeric,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION set_freight_pricing_model(numeric,numeric,numeric,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.set_freight_pricing_rate(p_rate numeric)
 RETURNS TABLE(rate_per_km_per_100kg numeric, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor_id UUID := auth.uid();
BEGIN
  IF v_actor_id IS NULL
    OR NOT public.has_role(v_actor_id, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only an administrator can change the freight pricing rate'
      USING ERRCODE = '42501';
  END IF;

  IF p_rate IS NULL OR p_rate < 1 OR p_rate > 10000000 THEN
    RAISE EXCEPTION 'The rate must be between 1 and 10,000,000 Kz'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  UPDATE public.freight_pricing_settings AS settings
  SET rate_per_km_per_100kg = p_rate,
      updated_at = NOW(),
      updated_by = v_actor_id
  WHERE settings.id = TRUE
  RETURNING settings.rate_per_km_per_100kg, settings.updated_at;
END;
$function$;
REVOKE ALL ON FUNCTION set_freight_pricing_rate(numeric) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION set_freight_pricing_rate(numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION set_freight_pricing_rate(numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION set_updated_at() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION set_updated_at() TO service_role;

CREATE OR REPLACE FUNCTION public.submit_p2p_beneficiary_application_complete(p_legal_name text, p_phone text, p_requested_channels text[], p_notes text, p_identity_document_type text, p_identity_document_number text, p_identity_document_expiry date, p_identity_document_path text, p_payout_channel text, p_bank_name text, p_payout_identifier text, p_payout_account_holder text, p_bank_proof_path text, p_application_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_id uuid := p_application_id; v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
  IF NOT public.is_p2p_beneficiary_onboarding_enabled() THEN RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED' USING ERRCODE='23514'; END IF;
  IF nullif(btrim(p_legal_name),'') IS NULL OR length(btrim(p_legal_name)) NOT BETWEEN 3 AND 160
    OR nullif(btrim(p_phone),'') IS NULL OR length(btrim(p_phone)) > 40 THEN
    RAISE EXCEPTION 'P2P_IDENTITY_CONTACT_REQUIRED' USING ERRCODE='22023';
  END IF;
  IF p_identity_document_type NOT IN ('bi','passport')
    OR nullif(btrim(p_identity_document_number),'') IS NULL
    OR length(btrim(p_identity_document_number)) NOT BETWEEN 5 AND 80 THEN
    RAISE EXCEPTION 'P2P_IDENTITY_DOCUMENT_DATA_REQUIRED' USING ERRCODE='22023';
  END IF;
  IF p_payout_channel <> 'bank_transfer'
    OR nullif(btrim(p_bank_name),'') IS NULL
    OR nullif(btrim(p_payout_identifier),'') IS NULL
    OR nullif(btrim(p_payout_account_holder),'') IS NULL
    OR lower(btrim(p_payout_account_holder)) <> lower(btrim(p_legal_name)) THEN
    RAISE EXCEPTION 'P2P_PAYOUT_ACCOUNT_DATA_INVALID' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.payment_institutions i
    WHERE i.institution_type='bank' AND i.active IS TRUE AND i.archived_at IS NULL
      AND lower(btrim(i.name))=lower(btrim(p_bank_name))) THEN
    RAISE EXCEPTION 'P2P_BANK_NOT_IN_ACTIVE_FINANCE_CATALOGUE' USING ERRCODE='22023';
  END IF;
  IF coalesce(array_length(p_requested_channels,1),0)=0
    OR EXISTS (SELECT 1 FROM unnest(p_requested_channels) AS requested(channel) WHERE requested.channel NOT IN (
      'bank_transfer','multicaixa_express','unitel_money','afrimoney','paypay','redotpay'
    ) OR NOT EXISTS (SELECT 1 FROM public.payment_institutions i
      WHERE i.active IS TRUE AND i.archived_at IS NULL
        AND CASE
          WHEN i.institution_type='bank' THEN 'bank_transfer'
          WHEN i.code='UNITEL_MONEY' THEN 'unitel_money'
          WHEN i.code='AFRIMONEY' THEN 'afrimoney'
          WHEN i.code='MULTICAIXA_EXPRESS' THEN 'multicaixa_express'
          WHEN i.code='PAYPAY' THEN 'paypay'
          WHEN i.code='REDOTPAY' THEN 'redotpay'
          ELSE NULL
        END = requested.channel)) THEN
    RAISE EXCEPTION 'PAYMENT_CHANNEL_NOT_IN_ACTIVE_FINANCE_CATALOGUE' USING ERRCODE='22023';
  END IF;
  IF p_identity_document_path <> v_user::text || '/' || v_id::text || '/identity'
    OR p_bank_proof_path <> v_user::text || '/' || v_id::text || '/bank-proof' THEN
    RAISE EXCEPTION 'P2P_DOCUMENT_PATH_INVALID' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='p2p-application-documents' AND o.name=p_identity_document_path)
    OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='p2p-application-documents' AND o.name=p_bank_proof_path) THEN
    RAISE EXCEPTION 'P2P_REQUIRED_DOCUMENTS_NOT_UPLOADED' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.p2p_beneficiary_applications a
    WHERE a.user_id=v_user AND a.status IN ('pending','under_review') AND a.id<>v_id) THEN
    RAISE EXCEPTION 'APPLICATION_ALREADY_PENDING' USING ERRCODE='23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.p2p_beneficiary_applications a
    WHERE a.id=v_id AND a.user_id=v_user AND a.invited_by IS NOT NULL
      AND a.user_consent_at IS NULL AND a.status IN ('pending','under_review')) THEN
    UPDATE public.p2p_beneficiary_applications
    SET legal_name=btrim(p_legal_name), phone=btrim(p_phone), requested_channels=p_requested_channels,
      notes=nullif(btrim(p_notes),''), user_consent_at=now(), updated_at=now()
    WHERE id=v_id AND user_id=v_user;
  ELSE
    INSERT INTO public.p2p_beneficiary_applications(
      id,user_id,status,legal_name,phone,requested_channels,notes,user_consent_at
    ) VALUES (
      v_id,v_user,'pending',btrim(p_legal_name),btrim(p_phone),p_requested_channels,
      nullif(btrim(p_notes),''),now()
    );
  END IF;
  INSERT INTO private.p2p_beneficiary_application_private(
    application_id,user_id,identity_document_type,identity_document_number,identity_document_expiry,
    identity_document_path,payout_channel,bank_name,payout_identifier,payout_account_holder,bank_proof_path
  ) VALUES (
    v_id,v_user,p_identity_document_type,btrim(p_identity_document_number),p_identity_document_expiry,
    p_identity_document_path,p_payout_channel,nullif(btrim(p_bank_name),''),btrim(p_payout_identifier),
    btrim(p_payout_account_holder),p_bank_proof_path
  );
  INSERT INTO public.p2p_audit_logs(actor_id,action,metadata)
  VALUES(v_user,'beneficiary.application.submitted',jsonb_build_object(
    'application_id',v_id,'documents_received',true,'payout_channel',p_payout_channel,
    'requested_channels',p_requested_channels
  ));
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION submit_p2p_beneficiary_application_complete(text,text,text[],text,text,text,date,text,text,text,text,text,text,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION submit_p2p_beneficiary_application_complete(text,text,text[],text,text,text,date,text,text,text,text,text,text,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.submit_p2p_beneficiary_application_complete(p_legal_name text, p_phone text, p_requested_channels text[], p_notes text, p_identity_document_type text, p_identity_document_number text, p_identity_document_expiry date, p_identity_document_path text, p_payout_channel text, p_bank_name text, p_payout_identifier text, p_payout_account_holder text, p_bank_proof_path text, p_application_id uuid, p_consent_confirmed boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF p_consent_confirmed IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'P2P_CANDIDATE_CONSENT_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN public.submit_p2p_beneficiary_application_complete(
   p_legal_name,p_phone,p_requested_channels,p_notes,p_identity_document_type,
   p_identity_document_number,p_identity_document_expiry,p_identity_document_path,
   p_payout_channel,p_bank_name,p_payout_identifier,p_payout_account_holder,
   p_bank_proof_path,p_application_id
 );
END;
$function$;
REVOKE ALL ON FUNCTION submit_p2p_beneficiary_application_complete(text,text,text[],text,text,text,date,text,text,text,text,text,text,uuid,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION submit_p2p_beneficiary_application_complete(text,text,text[],text,text,text,date,text,text,text,text,text,text,uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION submit_p2p_beneficiary_application_complete(text,text,text[],text,text,text,date,text,text,text,text,text,text,uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.submit_p2p_beneficiary_application_complete_v2(p_legal_name text, p_phone text, p_requested_channels text[], p_notes text, p_identity_document_type text, p_identity_document_number text, p_identity_document_expiry date, p_identity_document_path text, p_payout_channel text, p_bank_name text, p_payout_identifier text, p_payout_account_holder text, p_bank_proof_path text, p_application_id uuid, p_consent_confirmed boolean, p_public_payment_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_application_id uuid;
BEGIN
  IF p_consent_confirmed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'P2P_CANDIDATE_CONSENT_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF p_public_payment_note IS NOT NULL AND length(btrim(p_public_payment_note)) > 500 THEN
    RAISE EXCEPTION 'P2P_PUBLIC_PAYMENT_NOTE_TOO_LONG' USING ERRCODE='22023';
  END IF;
  v_application_id := public.submit_p2p_beneficiary_application_complete(
    p_legal_name,p_phone,p_requested_channels,p_notes,p_identity_document_type,
    p_identity_document_number,p_identity_document_expiry,p_identity_document_path,
    p_payout_channel,p_bank_name,p_payout_identifier,p_payout_account_holder,
    p_bank_proof_path,p_application_id
  );
  UPDATE private.p2p_beneficiary_application_private
  SET public_payment_note = nullif(btrim(p_public_payment_note),''), updated_at=now()
  WHERE application_id=v_application_id AND user_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_PRIVATE_APPLICATION_RECORD_MISSING'; END IF;
  RETURN v_application_id;
END;
$function$;
REVOKE ALL ON FUNCTION submit_p2p_beneficiary_application_complete_v2(text,text,text[],text,text,text,date,text,text,text,text,text,text,uuid,boolean,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION submit_p2p_beneficiary_application_complete_v2(text,text,text[],text,text,text,date,text,text,text,text,text,text,uuid,boolean,text) TO authenticated;
GRANT EXECUTE ON FUNCTION submit_p2p_beneficiary_application_complete_v2(text,text,text[],text,text,text,date,text,text,text,text,text,text,uuid,boolean,text) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_auth_user_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_provider text;
  v_avatar_url text;
  v_full_name text;
  v_email_provider text := public.classify_email_provider(NEW.email);
BEGIN
  SELECT i.provider INTO v_provider
  FROM auth.identities AS i
  WHERE i.user_id = NEW.id
  ORDER BY i.created_at ASC
  LIMIT 1;

  v_provider := COALESCE(NULLIF(v_provider, ''), NULLIF(NEW.raw_app_meta_data->>'provider', ''), 'email');
  v_avatar_url := NULLIF(COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture'), '');
  v_full_name := COALESCE(NULLIF(NEW.raw_user_meta_data->>'name', ''), NULLIF(NEW.raw_user_meta_data->>'full_name', ''), split_part(NEW.email, '@', 1));

  INSERT INTO public.users (id, email, full_name, email_verified, phone_verified, avatar_url, auth_provider, email_provider, updated_at)
  VALUES (NEW.id, NEW.email, v_full_name, NEW.email_confirmed_at IS NOT NULL, false, v_avatar_url, v_provider, v_email_provider, now())
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    email_verified = public.users.email_verified OR EXCLUDED.email_verified,
    auth_provider = EXCLUDED.auth_provider,
    email_provider = EXCLUDED.email_provider,
    avatar_url = COALESCE(public.users.avatar_url, EXCLUDED.avatar_url),
    updated_at = now();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION sync_auth_user_profile() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION sync_auth_user_profile() TO service_role;

CREATE OR REPLACE FUNCTION public.sync_email_verification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_type TEXT;
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL 
     AND (OLD.email_confirmed_at IS NULL OR NEW.email_confirmed_at <> OLD.email_confirmed_at) THEN
     
     SELECT user_type::TEXT
     INTO v_user_type
     FROM public.users
     WHERE email = NEW.email
     LIMIT 1;
     
     UPDATE public.users
     SET email_verified = true,
         updated_at = NOW()
     WHERE email = NEW.email;
     
     INSERT INTO public.audit_logs (
       event_type,
       user_email,
       user_id,
       user_type,
       ip_address,
       details,
       action
     )
     VALUES (
       'EMAIL_CONFIRMED',
       NEW.email,
       NEW.id,
       v_user_type,
       current_setting('request.headers', true)::json->>'x-real-ip',
       jsonb_build_object(
         'confirmed_at', NEW.email_confirmed_at,
         'auth_role', current_user,
         'trigger_time', NOW()
       ),
       'EMAIL_CONFIRMED'
     );
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION sync_email_verification() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION sync_email_verification() TO service_role;

CREATE OR REPLACE FUNCTION public.update_green_point_order_status(p_order_id uuid, p_status text)
 RETURNS green_point_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  target_order public.green_point_orders%rowtype;
  updated_order public.green_point_orders%rowtype;
  allowed_next_statuses text[];
begin
  if auth.uid() is null or not public.is_agrilink_admin() then
    raise exception 'Only AgriLink administrators can update pickup orders';
  end if;

  select * into target_order
  from public.green_point_orders o
  where o.id = p_order_id
  for update;
  if not found then
    raise exception 'Pickup order not found';
  end if;

  allowed_next_statuses := case target_order.status
    when 'reserved' then array['confirmed', 'cancelled']
    when 'confirmed' then array['ready', 'cancelled']
    when 'ready' then array['picked_up', 'cancelled']
    else array[]::text[]
  end;
  if p_status is null or not (p_status = any(allowed_next_statuses)) then
    raise exception 'Invalid pickup order status transition';
  end if;

  if p_status = 'cancelled' then
    update public.green_point_products gpp
    set stock_quantity = gpp.stock_quantity + items.quantity,
        updated_at = now()
    from (
      select oi.product_id, sum(oi.quantity) as quantity
      from public.green_point_order_items oi
      where oi.order_id = target_order.id
      group by oi.product_id
    ) items
    where gpp.id = items.product_id;
  end if;

  update public.green_point_orders
  set status = p_status, updated_at = now()
  where id = target_order.id
  returning * into updated_order;
  return updated_order;
end;
$function$;
REVOKE ALL ON FUNCTION update_green_point_order_status(uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION update_green_point_order_status(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION update_green_point_order_status(uuid,text) TO service_role;

-- Restore P2P, payment-attempt and auth-profile triggers.
DROP TRIGGER IF EXISTS "on_auth_user_created" ON "auth"."users";
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();

DROP TRIGGER IF EXISTS "sync_auth_user_profile_insert" ON "auth"."users";
CREATE TRIGGER sync_auth_user_profile_insert AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION sync_auth_user_profile();

DROP TRIGGER IF EXISTS "sync_auth_user_profile_update" ON "auth"."users";
CREATE TRIGGER sync_auth_user_profile_update AFTER UPDATE OF email_confirmed_at, raw_app_meta_data, raw_user_meta_data ON auth.users FOR EACH ROW EXECUTE FUNCTION sync_auth_user_profile();

DROP TRIGGER IF EXISTS "sync_email_verification_trigger" ON "auth"."users";
CREATE TRIGGER sync_email_verification_trigger AFTER UPDATE ON auth.users FOR EACH ROW EXECUTE FUNCTION sync_email_verification();

DROP TRIGGER IF EXISTS "trg_enforce_p2p_beneficiary_compliance_gate" ON "public"."p2p_beneficiaries";
CREATE TRIGGER trg_enforce_p2p_beneficiary_compliance_gate BEFORE INSERT OR UPDATE ON p2p_beneficiaries FOR EACH ROW EXECUTE FUNCTION enforce_p2p_beneficiary_compliance_gate();

DROP TRIGGER IF EXISTS "trg_guard_p2p_beneficiary_kyc" ON "public"."p2p_beneficiaries";
CREATE TRIGGER trg_guard_p2p_beneficiary_kyc BEFORE INSERT OR UPDATE OF status, availability_status ON p2p_beneficiaries FOR EACH ROW EXECUTE FUNCTION private.guard_p2p_beneficiary_kyc();

DROP TRIGGER IF EXISTS "trg_prevent_reactivation_of_banned_p2p_beneficiary" ON "public"."p2p_beneficiaries";
CREATE TRIGGER trg_prevent_reactivation_of_banned_p2p_beneficiary BEFORE UPDATE OF status ON p2p_beneficiaries FOR EACH ROW EXECUTE FUNCTION prevent_reactivation_of_banned_p2p_beneficiary();

DROP TRIGGER IF EXISTS "trg_stage_p2p_application_payout_account" ON "public"."p2p_beneficiaries";
CREATE TRIGGER trg_stage_p2p_application_payout_account AFTER INSERT OR UPDATE OF application_id, approved_at ON p2p_beneficiaries FOR EACH ROW EXECUTE FUNCTION private.stage_p2p_application_payout_account();

DROP TRIGGER IF EXISTS "trg_payment_attempts_updated_at" ON "public"."payment_attempts";
CREATE TRIGGER trg_payment_attempts_updated_at BEFORE UPDATE ON payment_attempts FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- Restore operational triggers whose functions are already defined by main.
DROP TRIGGER IF EXISTS set_freight_load_order_participants ON public.freight_loads;
CREATE TRIGGER set_freight_load_order_participants
BEFORE INSERT OR UPDATE OF pre_order_id ON public.freight_loads
FOR EACH ROW EXECUTE FUNCTION public.set_freight_load_order_participants();

DROP TRIGGER IF EXISTS update_freight_loads_updated_at ON public.freight_loads;
CREATE TRIGGER update_freight_loads_updated_at
BEFORE UPDATE ON public.freight_loads
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trigger_orders_updated_at ON public.orders;
CREATE TRIGGER trigger_orders_updated_at
BEFORE UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Encrypted chat notifications and conversation previews never read plaintext content.
DROP TRIGGER IF EXISTS notify_message_trigger ON public.messages;
CREATE TRIGGER notify_message_trigger
AFTER INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.notify_message_sent();

DROP TRIGGER IF EXISTS trg_update_conversation_on_message ON public.messages;
CREATE TRIGGER trg_update_conversation_on_message
AFTER INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.update_conversation_on_message();

-- Restore the invoker-secure driver compatibility view.
CREATE OR REPLACE VIEW public.driver_freight_loads WITH (security_invoker=true) AS
 SELECT id,
    product_name,
    weight_kg,
    origin_label,
    destination_label,
    pickup_date,
    pickup_window_start,
    pickup_window_end,
    expected_arrival_at,
    origin_lat,
    origin_lng,
    destination_lat,
    destination_lng,
    offered_price,
    currency,
    status,
    route_distance_km,
    route_duration_minutes,
    driver_id,
    supplier_handover_confirmed_at,
    driver_pickup_confirmed_at,
    driver_delivery_confirmed_at,
    buyer_receipt_confirmed_at,
    accepted_at
   FROM freight_loads;;
REVOKE ALL ON TABLE public.driver_freight_loads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.driver_freight_loads TO authenticated, service_role;

-- Seed singleton rows only when absent; never overwrite live values.

INSERT INTO public.freight_pricing_settings
 (id,rate_per_km_per_100kg,base_fare_kz,rate_per_km_kz,rate_per_100kg_kz,category_multipliers)
VALUES (true,NULL,40,200,400,'{"frutas":1,"citrus":1,"legumes":1,"verduras":1,"cereais":1,"tempero":1,"pescado":1,"carnes":1,"ovos":1,"paes":1,"lacteos":1,"bebidas":1}'::jsonb)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.map_geocoding_state (singleton) VALUES (true) ON CONFLICT (singleton) DO NOTHING;


-- Retire production-only legacy endpoints already removed from main.
DROP FUNCTION IF EXISTS public.accept_freight_load(uuid);
DROP FUNCTION IF EXISTS public.get_public_user_profile(uuid);
COMMIT;
