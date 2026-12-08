-- Atribuir a role administrativa apenas se a conta já existir no schema.
-- Em replay limpo, utilizadores reais não são semeados por migrations; evitar
-- inserir um user_id órfão que viole user_roles_user_id_fkey.
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'
FROM public.users
WHERE id = 'eb918895-0477-4bba-b0b7-b12f23e15f9a'::uuid
ON CONFLICT (user_id, role) DO NOTHING;
