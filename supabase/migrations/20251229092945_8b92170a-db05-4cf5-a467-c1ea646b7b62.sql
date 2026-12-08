-- Add the super-root marker without assuming that the legacy production
-- identity is present in a fresh database.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_super_root boolean DEFAULT false;

UPDATE public.users AS u
SET is_super_root = true
WHERE u.id = '25a7fafb-ab0f-4ec4-a126-f6a837c8c123'
  AND EXISTS (
    SELECT 1 FROM auth.users AS au WHERE au.id = u.id
  );

CREATE OR REPLACE FUNCTION public.is_super_root(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id = _user_id
      AND is_super_root = true
      AND is_root_admin = true
  ) AND public.has_role(_user_id, 'admin');
$$;
