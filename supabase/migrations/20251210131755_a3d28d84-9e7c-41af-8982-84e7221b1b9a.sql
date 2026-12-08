-- Inserir role de admin para suporteagrilink@gmail.com, caso a conta já exista.
-- Em replay limpo a conta pode não estar provisionada; não criar utilizadores
-- artificiais nem violar a FK de auth.users.
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role
FROM auth.users
WHERE id = 'eb918895-0477-4bba-b0b7-b12f23e15f9a'::uuid
ON CONFLICT (user_id, role) DO NOTHING;
