-- Grant legacy root permissions only when the production identity exists.
-- Clean replay has no production auth/profile records and must not invent one.
INSERT INTO public.admin_permissions (user_id, permission, granted_by)
SELECT u.id, p.permission::public.admin_permission, u.id
FROM public.users AS u
CROSS JOIN (VALUES
  ('manage_users'),
  ('manage_products'),
  ('manage_orders'),
  ('manage_support'),
  ('manage_sourcing'),
  ('view_analytics'),
  ('manage_admins')
) AS p(permission)
WHERE u.id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'
ON CONFLICT DO NOTHING;
