-- Grant the designated root account its administrative permissions only
-- when that account exists in the application user table.
INSERT INTO public.admin_permissions (user_id, permission, granted_by)
SELECT actor.id, permissions.permission::public.admin_permission, actor.id
FROM public.users AS actor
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
WHERE actor.id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'
ON CONFLICT DO NOTHING;
