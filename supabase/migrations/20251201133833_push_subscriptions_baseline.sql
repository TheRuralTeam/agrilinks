-- Reproducible base definition for browser push subscriptions.
-- The historical 20251201133834 migration enables RLS and adds policies.
-- Shape and uniqueness were inspected read-only in production on 2026-12-04.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  auth_key text NOT NULL,
  p256dh_key text NOT NULL,
  created_at timestamp without time zone DEFAULT now(),
  updated_at timestamp without time zone DEFAULT now(),
  CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint),
  CONSTRAINT push_subscriptions_user_id_endpoint_key UNIQUE (user_id, endpoint)
);

COMMENT ON TABLE public.push_subscriptions IS
  'Browser push subscription endpoints owned by an authenticated user.';
