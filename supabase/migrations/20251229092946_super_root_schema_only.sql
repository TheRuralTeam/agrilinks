-- Rebuild the super-root schema without replaying environment-specific
-- administrator identity seeds from historical production migrations.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_super_root boolean DEFAULT false;

CREATE OR REPLACE FUNCTION public.is_super_root(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id = _user_id
      AND is_super_root = true
      AND is_root_admin = true
  )
  AND public.has_role(_user_id, 'admin'::public.app_role);
$$;

REVOKE ALL ON FUNCTION public.is_super_root(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_root(uuid) TO authenticated, service_role;
