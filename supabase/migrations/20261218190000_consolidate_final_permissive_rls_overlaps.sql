-- Consolidate the final two permissive RLS overlaps reported by Supabase.
-- The freight-load SELECT predicate preserves the additional open-load visibility.
-- The authenticated profile-cover UPDATE policy is fully covered by the existing
-- public UPDATE policy, which already limits writes to the same user or an admin.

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

DROP POLICY "Freight participants can read their loads"
ON public.freight_loads;

DROP POLICY "Users can update own profile cover"
ON public.users;
