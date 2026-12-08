-- Restrict anonymous reads to the public marketplace surface.
-- Sensitive and operational tables remain available only through authenticated/RLS-protected paths.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;

-- Some legacy catalogue/ads objects are optional and are absent from clean
-- schema history. Grant the public surface only for objects that exist.
DO $grant$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'agrilink_ads',
    'comment_likes',
    'comment_replies',
    'green_point_products',
    'green_points',
    'market_prices',
    'product_comments',
    'product_likes',
    'products',
    'public_user_profiles',
    'products_public'
  ]
  LOOP
    IF to_regclass(format('public.%I', v_table)) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon', v_table);
    END IF;
  END LOOP;
END;
$grant$;
