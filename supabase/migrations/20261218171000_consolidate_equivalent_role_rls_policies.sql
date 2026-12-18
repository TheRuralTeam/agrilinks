-- Consolidate permissive policies only where role set and command match.
-- Each USING/WITH CHECK is the exact OR-union of the policies being replaced.
BEGIN;

DROP POLICY IF EXISTS "Freight parties can view GPS history" ON public.freight_load_location_history;
DROP POLICY IF EXISTS "Freight parties can view location history" ON public.freight_load_location_history;
CREATE POLICY "Freight parties can view location history"
ON public.freight_load_location_history
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.freight_loads AS load
    WHERE load.id = freight_load_location_history.freight_load_id
      AND (
        load.created_by = (SELECT auth.uid())
        OR load.driver_id = (SELECT auth.uid())
        OR load.supplier_id = (SELECT auth.uid())
        OR load.buyer_id = (SELECT auth.uid())
        OR is_agrilink_admin()
        OR has_role((SELECT auth.uid()), 'admin'::app_role)
        OR EXISTS (
          SELECT 1
          FROM public.pre_orders
          WHERE pre_orders.id = load.pre_order_id
            AND pre_orders.user_id = (SELECT auth.uid())
        )
      )
  )
);

DROP POLICY IF EXISTS "Admins view all futures contracts" ON public.futures_contracts;
DROP POLICY IF EXISTS "Buyers manage own futures contracts" ON public.futures_contracts;
DROP POLICY IF EXISTS "Producers view assigned futures contracts" ON public.futures_contracts;
CREATE POLICY "Participants view futures contracts"
ON public.futures_contracts
FOR SELECT TO authenticated
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR has_role((SELECT auth.uid()), 'moderator'::app_role)
  OR (SELECT auth.uid()) = buyer_id
  OR (SELECT auth.uid()) = producer_id
);

DROP POLICY IF EXISTS "Admins manage all futures contracts" ON public.futures_contracts;
DROP POLICY IF EXISTS "Buyers update own futures contracts" ON public.futures_contracts;
DROP POLICY IF EXISTS "Producers update assigned futures contracts" ON public.futures_contracts;
CREATE POLICY "Participants update futures contracts"
ON public.futures_contracts
FOR UPDATE TO authenticated
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = buyer_id
  OR (SELECT auth.uid()) = producer_id
)
WITH CHECK (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = buyer_id
  OR (SELECT auth.uid()) = producer_id
);

COMMIT;
