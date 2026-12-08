-- Promote the designated root administrator only when the account exists.
-- Clean migration replays intentionally do not seed real user accounts.
UPDATE public.users
SET is_root_admin = true, updated_at = now()
WHERE id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'::uuid;

-- Keep the role assignment idempotent and avoid an orphaned user_roles row.
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'
FROM public.users
WHERE id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'::uuid
ON CONFLICT (user_id, role) DO NOTHING;
