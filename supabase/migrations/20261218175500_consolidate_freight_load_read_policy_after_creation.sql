-- The freight-load policy is created in 20261218175000. Keep this
-- follow-up after that migration so the clean replay alters an existing policy.
-- The expression is an OR-union preserving participant access and the explicit
-- public-open-load visibility established in production.
ALTER POLICY "Admins and freight participants read loads"
ON public.freight_loads
USING (
  is_agrilink_admin()
  OR status = 'open'
  OR (
    status = ANY (ARRAY['available'::text, 'open'::text, 'agendado'::text])
    AND driver_id IS NULL
  )
  OR created_by = (SELECT auth.uid())
  OR driver_id = (SELECT auth.uid())
  OR supplier_id = (SELECT auth.uid())
  OR buyer_id = (SELECT auth.uid())
  OR is_root_admin((SELECT auth.uid()))
  OR has_role((SELECT auth.uid()), 'support_agent'::app_role)
  OR has_admin_permission((SELECT auth.uid()), 'manage_orders'::admin_permission)
  OR has_admin_permission((SELECT auth.uid()), 'manage_payments'::admin_permission)
  OR EXISTS (
    SELECT 1 FROM public.pre_orders po
    WHERE po.id = freight_loads.pre_order_id
      AND po.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = freight_loads.order_id
      AND o.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1 FROM public.products p
    WHERE p.id = freight_loads.product_id
      AND p.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Freight participants can read their loads" ON public.freight_loads;
DROP POLICY IF EXISTS "Marketplace and freight participants can read loads" ON public.freight_loads;
