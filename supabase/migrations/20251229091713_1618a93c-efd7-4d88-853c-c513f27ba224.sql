-- Optional bootstrap promotion for the designated root account.
-- Keep clean replay independent from application-user seed data.
UPDATE public.users
SET is_root_admin = true, updated_at = now()
WHERE id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123';

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::app_role
FROM public.users
WHERE id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'
ON CONFLICT (user_id, role) DO NOTHING;
