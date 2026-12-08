-- Preserve the legacy root-admin promotion when its account exists.
-- A clean database intentionally has no production auth.users/public.users rows,
-- so this identity-specific migration must not create an orphan user_roles row.
UPDATE public.users AS u
SET is_root_admin = true,
    updated_at = now()
WHERE u.id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'
  AND EXISTS (
    SELECT 1
    FROM auth.users AS au
    WHERE au.id = u.id
  );

INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'admin'::public.app_role
FROM public.users AS u
JOIN auth.users AS au ON au.id = u.id
WHERE u.id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'
ON CONFLICT (user_id, role) DO NOTHING;
