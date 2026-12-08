-- Reconstructed baseline for the Green Points directory and catalog.
--
-- Recovery provenance:
-- These tables exist in the linked Supabase catalog and in the supplied
-- schema snapshot, but no CREATE TABLE migration exists in this repository.
-- Definitions below are reconstructed from the snapshot and verified against
-- information_schema, pg_constraint, pg_indexes and pg_policies in the linked
-- project. This is not claimed to be the original historical migration.
--
-- This migration is intentionally before 20261202223853, which grants anon
-- SELECT on both tables.

CREATE TABLE public.green_points (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  province text NOT NULL,
  municipality text NOT NULL,
  address text NOT NULL,
  phone text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  location_lat double precision,
  location_lng double precision,
  CONSTRAINT green_points_pkey PRIMARY KEY (id),
  CONSTRAINT green_points_name_check
    CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  CONSTRAINT green_points_location_pair_check
    CHECK (
      (location_lat IS NULL AND location_lng IS NULL) OR
      (
        location_lat IS NOT NULL AND location_lng IS NOT NULL AND
        location_lat BETWEEN -90 AND 90 AND
        location_lng BETWEEN -180 AND 180
      )
    )
);

CREATE TABLE public.green_point_products (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  point_id uuid NOT NULL,
  product_name text NOT NULL,
  description text,
  unit text NOT NULL DEFAULT 'kg',
  price numeric NOT NULL,
  market_price numeric NOT NULL,
  stock_quantity numeric NOT NULL DEFAULT 0,
  is_available boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  image_url text,
  CONSTRAINT green_point_products_pkey PRIMARY KEY (id),
  CONSTRAINT green_point_products_product_name_check
    CHECK (char_length(btrim(product_name)) BETWEEN 2 AND 120),
  CONSTRAINT green_point_products_price_check CHECK (price > 0),
  CONSTRAINT green_point_products_check CHECK (market_price > price),
  CONSTRAINT green_point_products_stock_quantity_check CHECK (stock_quantity >= 0),
  CONSTRAINT green_point_products_point_id_fkey
    FOREIGN KEY (point_id) REFERENCES public.green_points(id) ON DELETE CASCADE
);

CREATE INDEX green_point_products_available_idx
  ON public.green_point_products (point_id, product_name)
  WHERE is_available AND stock_quantity > 0;

ALTER TABLE public.green_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.green_point_products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage green points"
  ON public.green_points
  FOR ALL TO authenticated
  USING (is_agrilink_admin())
  WITH CHECK (is_agrilink_admin());

CREATE POLICY "Anyone can read active green points"
  ON public.green_points
  FOR SELECT TO anon, authenticated
  USING (is_active OR is_agrilink_admin());

CREATE POLICY "Admins manage green point products"
  ON public.green_point_products
  FOR ALL TO authenticated
  USING (is_agrilink_admin())
  WITH CHECK (is_agrilink_admin());

CREATE POLICY "Anyone can read available green point products"
  ON public.green_point_products
  FOR SELECT TO anon, authenticated
  USING (
    (
      is_available AND EXISTS (
        SELECT 1
        FROM public.green_points AS gp
        WHERE gp.id = green_point_products.point_id
          AND gp.is_active
      )
    )
    OR is_agrilink_admin()
  );
