-- Restrict anonymous reads to the public marketplace surface.
-- Sensitive and operational tables remain available only through authenticated/RLS-protected paths.

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;

GRANT SELECT ON TABLE
  public.agrilink_ads,
  public.comment_likes,
  public.comment_replies,
  public.green_point_products,
  public.green_points,
  public.market_prices,
  public.product_comments,
  public.product_likes,
  public.products,
  public.public_user_profiles,
  public.products_public
TO anon;
