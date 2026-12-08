-- Conceder permissões administrativas à conta root superior apenas quando
-- ela existir na tabela public.users. O replay limpo não deve fabricar uma
-- identidade de produção nem violar as FKs de user_id/granted_by.
INSERT INTO public.admin_permissions (user_id, permission, granted_by)
SELECT u.id, p.permission, u.id
FROM public.users AS u
CROSS JOIN (
  VALUES
    ('manage_users'::public.admin_permission),
    ('manage_products'::public.admin_permission),
    ('manage_orders'::public.admin_permission),
    ('manage_support'::public.admin_permission),
    ('manage_sourcing'::public.admin_permission),
    ('view_analytics'::public.admin_permission),
    ('manage_admins'::public.admin_permission)
) AS p(permission)
WHERE u.id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'::uuid
ON CONFLICT (user_id, permission) DO NOTHING;
