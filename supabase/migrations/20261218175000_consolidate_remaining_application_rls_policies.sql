BEGIN;

-- The pre-order buyer predicate is already included verbatim in the participant policy.
DROP POLICY IF EXISTS "AgriLink admins can read dashboard freight_loads" ON public.freight_loads;
DROP POLICY IF EXISTS "Pre-order buyers can view linked freight loads" ON public.freight_loads;
CREATE POLICY "Admins and freight participants read loads"
ON public.freight_loads FOR SELECT TO authenticated
USING (
  is_agrilink_admin()
  OR (
    ((status = ANY (ARRAY['available'::text, 'open'::text, 'agendado'::text])) AND driver_id IS NULL)
    OR created_by = (SELECT auth.uid())
    OR driver_id = (SELECT auth.uid())
    OR supplier_id = (SELECT auth.uid())
    OR buyer_id = (SELECT auth.uid())
    OR is_root_admin((SELECT auth.uid()))
    OR has_role((SELECT auth.uid()), 'support_agent'::app_role)
    OR has_admin_permission((SELECT auth.uid()), 'manage_orders'::admin_permission)
    OR has_admin_permission((SELECT auth.uid()), 'manage_payments'::admin_permission)
    OR EXISTS (SELECT 1 FROM public.pre_orders po WHERE po.id = freight_loads.pre_order_id AND po.user_id = (SELECT auth.uid()))
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = freight_loads.order_id AND o.user_id = (SELECT auth.uid()))
    OR EXISTS (SELECT 1 FROM public.products p WHERE p.id = freight_loads.product_id AND p.user_id = (SELECT auth.uid()))
  )
);

DROP POLICY IF EXISTS "Admins podem ver todos os pre-orders" ON public.pre_orders;
DROP POLICY IF EXISTS "Assistentes podem ver todos os pre-orders" ON public.pre_orders;
DROP POLICY IF EXISTS "Usuários podem ver seus próprios pre-orders" ON public.pre_orders;
CREATE POLICY "Admins assistants and owners read pre-orders"
ON public.pre_orders FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_support_agent((SELECT auth.uid()))
  OR (SELECT auth.uid()) = user_id
);

DROP POLICY IF EXISTS "Admins podem ver todos os pedidos de sourcing" ON public.sourcing_requests;
DROP POLICY IF EXISTS "Usuários podem ver seus próprios pedidos de sourcing" ON public.sourcing_requests;
CREATE POLICY "Admins and owners read sourcing requests"
ON public.sourcing_requests FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = user_id
);

DROP POLICY IF EXISTS "Definer can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can create own notifications" ON public.notifications;
CREATE POLICY "Definer and owners insert notifications"
ON public.notifications FOR INSERT TO public
WITH CHECK (
  CURRENT_USER = 'postgres'::name
  OR (SELECT auth.uid()) = user_id
);

DROP POLICY IF EXISTS "Admin managers can grant admin and support roles" ON public.user_roles;
DROP POLICY IF EXISTS "Users can insert own user role on signup" ON public.user_roles;
CREATE POLICY "Admin managers and signup users insert roles"
ON public.user_roles FOR INSERT TO authenticated
WITH CHECK (
  (
    role = ANY (ARRAY['admin'::app_role, 'support_agent'::app_role])
    AND (
      is_root_admin((SELECT auth.uid()))
      OR has_admin_permission((SELECT auth.uid()), 'manage_admins'::admin_permission)
    )
  )
  OR (
    (SELECT auth.uid()) = user_id
    AND role = 'user'::app_role
  )
);

COMMIT;
