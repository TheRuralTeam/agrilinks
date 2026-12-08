-- Promover a conta a root admin apenas quando ela estiver provisionada.
-- Em replay limpo, não existe utilizador correspondente e a migration deve
-- continuar sem criar uma identidade artificial ou violar a FK de auth.users.
UPDATE public.users
SET is_root_admin = true, updated_at = now()
WHERE id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'::uuid;

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role
FROM public.users
WHERE id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'::uuid
ON CONFLICT (user_id, role) DO NOTHING;
