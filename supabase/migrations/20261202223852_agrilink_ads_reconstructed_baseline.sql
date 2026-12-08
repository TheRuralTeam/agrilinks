-- Reconstructed baseline for the legacy Agrilink Ads table.
--
-- Recovery provenance:
-- The table is present in the linked Supabase catalog and in the supplied
-- schema snapshot, but no CREATE TABLE migration exists in this repository.
-- The following definition was reconstructed from information_schema,
-- pg_constraint, pg_indexes, pg_policies and pg_class on the linked project,
-- cross-checked against the supplied schema snapshot. It is not claimed to
-- be the original historical migration.
--
-- Keep this immediately before 20261202223853_restrict_anonymous_table_read_surface.sql,
-- which grants anon SELECT on this table.

CREATE TABLE public.agrilink_ads (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL,
  target_url text NOT NULL,
  image_urls text[] NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  rating_sum integer NOT NULL DEFAULT 0,
  rating_count integer NOT NULL DEFAULT 0,
  rating_average numeric NOT NULL DEFAULT 0,
  advertiser_name text,
  CONSTRAINT agrilink_ads_pkey PRIMARY KEY (id),
  CONSTRAINT agrilink_ads_title_check
    CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  CONSTRAINT agrilink_ads_description_check
    CHECK (char_length(btrim(description)) BETWEEN 10 AND 3000),
  CONSTRAINT agrilink_ads_target_url_check
    CHECK (target_url ~* '^https?://'),
  CONSTRAINT agrilink_ads_image_urls_check
    CHECK (cardinality(image_urls) >= 3),
  CONSTRAINT agrilink_ads_status_check
    CHECK (status = ANY (ARRAY['draft'::text, 'active'::text, 'paused'::text])),
  CONSTRAINT agrilink_ads_rating_sum_check CHECK (rating_sum >= 0),
  CONSTRAINT agrilink_ads_rating_count_check CHECK (rating_count >= 0),
  CONSTRAINT agrilink_ads_rating_average_check
    CHECK (rating_average >= 0 AND rating_average <= 5),
  CONSTRAINT agrilink_ads_advertiser_name_length
    CHECK (
      advertiser_name IS NULL OR
      (char_length(btrim(advertiser_name)) >= 2 AND
       char_length(btrim(advertiser_name)) <= 100)
    ),
  CONSTRAINT agrilink_ads_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE INDEX agrilink_ads_active_created_idx
  ON public.agrilink_ads (created_at DESC)
  WHERE status = 'active';

ALTER TABLE public.agrilink_ads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can create Agrilink ads"
  ON public.agrilink_ads
  FOR INSERT TO authenticated
  WITH CHECK (
    is_agrilink_admin() AND created_by = (SELECT auth.uid())
  );

CREATE POLICY "Admins can delete Agrilink ads"
  ON public.agrilink_ads
  FOR DELETE TO authenticated
  USING (is_agrilink_admin());

CREATE POLICY "Admins can update Agrilink ads"
  ON public.agrilink_ads
  FOR UPDATE TO authenticated
  USING (is_agrilink_admin())
  WITH CHECK (is_agrilink_admin());

CREATE POLICY "Anyone can read active Agrilink ads"
  ON public.agrilink_ads
  FOR SELECT TO anon, authenticated
  USING (status = 'active' OR is_agrilink_admin());
