-- Remove administrator SELECT policies that are fully subsumed by unrestricted public SELECT policies.
-- Public SELECT policies already expose every row on these tables to all roles, including admins.
-- No access is reduced; write policies and all other table policies remain unchanged.
BEGIN;
DROP POLICY IF EXISTS "Admins podem ver todos os likes" ON public.comment_likes;
DROP POLICY IF EXISTS "Admins podem ver todas as respostas" ON public.comment_replies;
DROP POLICY IF EXISTS "Admins podem ver todos os comentários" ON public.product_comments;
DROP POLICY IF EXISTS "Admins podem ver todos os likes" ON public.product_likes;
COMMIT;
