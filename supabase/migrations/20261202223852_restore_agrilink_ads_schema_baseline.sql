-- Restore the legacy advertising schema required by the public read-surface grants.
-- Production already contains these relations; IF NOT EXISTS keeps deployed databases intact.
BEGIN;

CREATE TABLE IF NOT EXISTS public.agrilink_ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 10 AND 3000),
  target_url text NOT NULL CHECK (target_url ~* '^https?://'),
  image_urls text[] NOT NULL CHECK (cardinality(image_urls) >= 3),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('draft', 'active', 'paused')),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  rating_sum integer NOT NULL DEFAULT 0 CHECK (rating_sum >= 0),
  rating_count integer NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  rating_average numeric(3,2) NOT NULL DEFAULT 0
    CHECK (rating_average >= 0 AND rating_average <= 5),
  advertiser_name text
    CHECK (
      advertiser_name IS NULL
      OR char_length(btrim(advertiser_name)) BETWEEN 2 AND 100
    )
);

CREATE TABLE IF NOT EXISTS public.agrilink_ad_ratings (
  ad_id uuid NOT NULL REFERENCES public.agrilink_ads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ad_id, user_id)
);

CREATE INDEX IF NOT EXISTS agrilink_ads_active_created_idx
  ON public.agrilink_ads (created_at DESC)
  WHERE status = 'active';

ALTER TABLE public.agrilink_ads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agrilink_ad_ratings ENABLE ROW LEVEL SECURITY;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'agrilink_ads'
      AND policyname = 'Anyone can read active Agrilink ads'
  ) THEN
    CREATE POLICY "Anyone can read active Agrilink ads"
      ON public.agrilink_ads FOR SELECT TO anon, authenticated
      USING (status = 'active' OR public.is_agrilink_admin());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'agrilink_ads'
      AND policyname = 'Admins can create Agrilink ads'
  ) THEN
    CREATE POLICY "Admins can create Agrilink ads"
      ON public.agrilink_ads FOR INSERT TO authenticated
      WITH CHECK (public.is_agrilink_admin() AND created_by = (SELECT auth.uid()));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'agrilink_ads'
      AND policyname = 'Admins can update Agrilink ads'
  ) THEN
    CREATE POLICY "Admins can update Agrilink ads"
      ON public.agrilink_ads FOR UPDATE TO authenticated
      USING (public.is_agrilink_admin())
      WITH CHECK (public.is_agrilink_admin());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'agrilink_ads'
      AND policyname = 'Admins can delete Agrilink ads'
  ) THEN
    CREATE POLICY "Admins can delete Agrilink ads"
      ON public.agrilink_ads FOR DELETE TO authenticated
      USING (public.is_agrilink_admin());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'agrilink_ad_ratings'
      AND policyname = 'Users can read their own Agrilink ad ratings'
  ) THEN
    CREATE POLICY "Users can read their own Agrilink ad ratings"
      ON public.agrilink_ad_ratings FOR SELECT TO authenticated
      USING (user_id = (SELECT auth.uid()));
  END IF;
END;
$migration$;

COMMIT;
