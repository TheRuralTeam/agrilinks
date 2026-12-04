-- Adicionar campo is_super_root para distinguir super roots de roots normais
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_super_root boolean DEFAULT false;

-- Root-account promotion is deliberately not seeded here. Privileged account
-- identity is environment-specific and must be provisioned through an audited
-- operational procedure, never by a hard-coded UUID in a schema migration.

-- Criar função para verificar se é super root
CREATE OR REPLACE FUNCTION public.is_super_root(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = _user_id AND is_super_root = true AND is_root_admin = true
  ) AND public.has_role(_user_id, 'admin'::public.app_role);
$$;
