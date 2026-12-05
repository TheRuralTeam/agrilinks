-- Public-safe views for neutral app browsing.
-- Expose only columns verified in the production schema. Keep private identity,
-- contact and authentication fields out of public views.

CREATE OR REPLACE VIEW public.users_public AS
SELECT
  u.id,
  u.full_name,
  u.avatar_url,
  u.user_type,
  u.agent_code,
  u.province_id,
  u.municipality_id,
  u.created_at
FROM public.users AS u;

CREATE OR REPLACE VIEW public.products_public
WITH (security_invoker = true)
AS
SELECT
  p.id,
  p.user_id,
  p.product_type,
  p.quantity,
  p.price,
  p.status,
  p.harvest_date,
  p.province_id,
  p.municipality_id,
  p.farmer_name,
  p.photos,
  p.description,
  p.created_at,
  p.updated_at
FROM public.products AS p
WHERE p.status = 'active';

GRANT SELECT ON public.users_public TO anon, authenticated;
GRANT SELECT ON public.products_public TO anon, authenticated;

COMMENT ON VIEW public.users_public IS
  'Public-safe user profile fields only; private identity, contact and authentication data are excluded.';
COMMENT ON VIEW public.products_public IS
  'Public active product catalogue; security_invoker enforces caller privileges and base-table RLS.';
