BEGIN;

DROP POLICY IF EXISTS "Admins podem deletar todos os produtos" ON public.products;
DROP POLICY IF EXISTS "Usuários podem deletar seus próprios produtos" ON public.products;
CREATE POLICY "Admins and owners delete products" ON public.products
FOR DELETE TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = user_id
);

DROP POLICY IF EXISTS "Todos podem ver produtos ativos" ON public.products;
DROP POLICY IF EXISTS "Admins and support agents read all products" ON public.products;
DROP POLICY IF EXISTS "Usuários podem ver seus próprios produtos" ON public.products;
CREATE POLICY "Public active products and authorized private product reads" ON public.products
FOR SELECT TO public
USING (
  status = 'active'
  OR (SELECT auth.uid()) = user_id
  OR has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_agrilink_admin()
  OR is_support_agent((SELECT auth.uid()))
);

DROP POLICY IF EXISTS "Sourcing managers create requests on behalf of users" ON public.sourcing_requests;
DROP POLICY IF EXISTS "Usuários podem criar pedidos de sourcing" ON public.sourcing_requests;
CREATE POLICY "Users and sourcing managers create sourcing requests" ON public.sourcing_requests
FOR INSERT TO public
WITH CHECK (
  (SELECT auth.uid()) = user_id
  OR is_agrilink_admin()
  OR has_role((SELECT auth.uid()), 'admin'::app_role)
  OR has_admin_permission((SELECT auth.uid()), 'manage_sourcing'::admin_permission)
);

DROP POLICY IF EXISTS "Sourcing managers and authorized admins read requests" ON public.sourcing_requests;
DROP POLICY IF EXISTS "Admins and owners read sourcing requests" ON public.sourcing_requests;
CREATE POLICY "Users and sourcing managers read sourcing requests" ON public.sourcing_requests
FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = user_id
  OR is_agrilink_admin()
  OR has_admin_permission((SELECT auth.uid()), 'manage_sourcing'::admin_permission)
);

DROP POLICY IF EXISTS "AgriLink admins can read dashboard users" ON public.users;
DROP POLICY IF EXISTS "Admins assistants and users read user records" ON public.users;
CREATE POLICY "Admins assistants and users read user records" ON public.users
FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_support_agent((SELECT auth.uid()))
  OR (SELECT auth.uid()) = id
  OR is_agrilink_admin()
);

DROP POLICY IF EXISTS "Users can update own profile cover" ON public.users;
DROP POLICY IF EXISTS "Admins and users update user records" ON public.users;
CREATE POLICY "Admins and users update user records" ON public.users
FOR UPDATE TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = id
)
WITH CHECK (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = id
);

COMMIT;
