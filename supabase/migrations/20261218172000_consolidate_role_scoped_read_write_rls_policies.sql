BEGIN;

DROP POLICY IF EXISTS "Administrators view marketplace commissions" ON public.commissions;
DROP POLICY IF EXISTS "Finance owner and delegated viewers can read commissions" ON public.commissions;
CREATE POLICY "Authorized finance users read marketplace commissions"
ON public.commissions FOR SELECT TO authenticated
USING (
  is_root_admin((SELECT auth.uid()))
  OR has_admin_permission((SELECT auth.uid()), 'view_analytics'::admin_permission)
  OR can_view_agri_finance()
);

DROP POLICY IF EXISTS "Admins read vehicle review history" ON public.driver_vehicle_reviews;
DROP POLICY IF EXISTS "Drivers read own vehicle review history" ON public.driver_vehicle_reviews;
CREATE POLICY "Drivers and authorized admins read vehicle review history"
ON public.driver_vehicle_reviews FOR SELECT TO authenticated
USING (
  has_admin_permission((SELECT auth.uid()), 'manage_users'::admin_permission)
  OR EXISTS (
    SELECT 1 FROM public.driver_vehicles v
    WHERE v.id = driver_vehicle_reviews.vehicle_id
      AND v.driver_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Admins can insert driver vehicles" ON public.driver_vehicles;
DROP POLICY IF EXISTS "Drivers can register own vehicles" ON public.driver_vehicles;
CREATE POLICY "Drivers and compliance admins insert driver vehicles"
ON public.driver_vehicles FOR INSERT TO authenticated
WITH CHECK (
  private.can_manage_driver_compliance()
  OR (
    driver_id = (SELECT auth.uid())
    AND verification_status = 'pending_review'
    AND is_active = true
    AND EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = (SELECT auth.uid())
        AND u.user_type::text = 'motorista'
    )
  )
);

DROP POLICY IF EXISTS "Admins can update driver vehicles" ON public.driver_vehicles;
DROP POLICY IF EXISTS "Drivers can update own vehicles" ON public.driver_vehicles;
CREATE POLICY "Drivers and compliance admins update driver vehicles"
ON public.driver_vehicles FOR UPDATE TO authenticated
USING (
  private.can_manage_driver_compliance()
  OR driver_id = (SELECT auth.uid())
)
WITH CHECK (
  private.can_manage_driver_compliance()
  OR driver_id = (SELECT auth.uid())
);

DROP POLICY IF EXISTS "AgriLink admins can read dashboard payment_providers" ON public.payment_providers;
DROP POLICY IF EXISTS payment_providers_read_enabled ON public.payment_providers;
CREATE POLICY "Enabled payment providers and admins can read providers"
ON public.payment_providers FOR SELECT TO authenticated
USING (enabled = true OR is_agrilink_admin());

DROP POLICY IF EXISTS "Buyers read purchases for own sourcing requests" ON public.sourcing_purchases;
DROP POLICY IF EXISTS "Sourcing managers read purchases" ON public.sourcing_purchases;
CREATE POLICY "Buyers and sourcing managers read sourcing purchases"
ON public.sourcing_purchases FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.sourcing_requests r
    WHERE r.id = sourcing_purchases.sourcing_request_id
      AND r.user_id = (SELECT auth.uid())
  )
  OR is_agrilink_admin()
  OR has_role((SELECT auth.uid()), 'admin'::app_role)
  OR has_admin_permission((SELECT auth.uid()), 'manage_sourcing'::admin_permission)
);

DROP POLICY IF EXISTS "Buyers read quote history for their own requests" ON public.sourcing_quote_events;
DROP POLICY IF EXISTS "Sourcing admins read quote history" ON public.sourcing_quote_events;
CREATE POLICY "Buyers and sourcing admins read quote history"
ON public.sourcing_quote_events FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.sourcing_requests r
    WHERE r.id = sourcing_quote_events.sourcing_request_id
      AND r.user_id = (SELECT auth.uid())
  )
  OR is_agrilink_admin()
  OR has_role((SELECT auth.uid()), 'admin'::app_role)
  OR has_admin_permission((SELECT auth.uid()), 'manage_sourcing'::admin_permission)
);

DROP POLICY IF EXISTS "Buyers read quotes for their own sourcing requests" ON public.sourcing_supplier_quotes;
DROP POLICY IF EXISTS "Sourcing managers read supplier quotes" ON public.sourcing_supplier_quotes;
CREATE POLICY "Buyers and sourcing managers read supplier quotes"
ON public.sourcing_supplier_quotes FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.sourcing_requests r
    WHERE r.id = sourcing_supplier_quotes.sourcing_request_id
      AND r.user_id = (SELECT auth.uid())
  )
  OR is_agrilink_admin()
  OR has_role((SELECT auth.uid()), 'admin'::app_role)
  OR has_admin_permission((SELECT auth.uid()), 'manage_sourcing'::admin_permission)
);

COMMIT;
