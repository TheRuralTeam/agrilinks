-- Remove only two exact duplicate RLS policies on public.users.
-- The retained English policies have identical role, command and predicates.
-- This is a no-op for authorization semantics; it reduces redundant policy evaluation.
BEGIN;

DROP POLICY IF EXISTS "Usuários podem inserir seus próprios dados" ON public.users;
DROP POLICY IF EXISTS "Usuários podem ver seus próprios dados" ON public.users;

COMMIT;
