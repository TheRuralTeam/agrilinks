-- Harden the public product catalogue view.
-- The view must enforce the caller's privileges and the products table RLS policies.
-- Public visitors and signed-in users may read the view, but must never mutate through it.

ALTER VIEW public.products_public
  SET (security_invoker = true);

REVOKE ALL PRIVILEGES ON TABLE public.products_public
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.products_public
  TO anon, authenticated;
