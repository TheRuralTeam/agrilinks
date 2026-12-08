-- Restrict anonymous reads to the explicitly approved public marketplace surface.
-- Historical schemas may not contain every optional/retired relation. Grant only
-- allowlisted relations that exist in this replay, without weakening the default
-- deny posture for all other public tables.

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;

DO $$
DECLARE
  relation_name text;
  allowed_relations constant text[] := ARRAY[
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
  ];
BEGIN
  FOREACH relation_name IN ARRAY allowed_relations
  LOOP
    IF to_regclass(format('public.%I', relation_name)) IS NOT NULL THEN
      EXECUTE format(
        'GRANT SELECT ON TABLE public.%I TO anon',
        relation_name
      );
    END IF;
  END LOOP;
END
$$;
