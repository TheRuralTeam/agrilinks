-- Grant the legacy root administrator's permissions only when the
-- corresponding auth/public identity exists. Empty-database replay must not
-- create production users or orphan permission rows.
INSERT INTO public.admin_permissions (user_id, permission, granted_by)
SELECT u.id, permission.permission::public.admin_permission, u.id
FROM public.users AS u
JOIN auth.users AS au ON au.id = u.id
CROSS JOIN (
  VALUES
    ('manage_users'),
    ('manage_products'),
    ('manage_orders'),
    ('manage_support'),
    ('manage_sourcing'),
    ('view_analytics'),
    ('manage_admins')
) AS permission(permission)
WHERE u.id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'
ON CONFLICT (user_id, permission) DO NOTHING;
