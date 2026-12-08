-- Grant root administrator permissions only when the designated account exists.
-- Clean migration replays do not create real user accounts.
INSERT INTO public.admin_permissions (user_id, permission, granted_by)
SELECT
  root_user.id,
  permissions.permission::public.admin_permission,
  root_user.id
FROM public.users AS root_user
CROSS JOIN (
  VALUES
    ('manage_users'),
    ('manage_products'),
    ('manage_orders'),
    ('manage_support'),
    ('manage_sourcing'),
    ('view_analytics'),
    ('manage_admins')
) AS permissions(permission)
WHERE root_user.id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'::uuid
ON CONFLICT (user_id, permission) DO NOTHING;
