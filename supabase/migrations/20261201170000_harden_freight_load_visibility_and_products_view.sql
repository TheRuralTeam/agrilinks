-- Restrict freight-load reads to public unassigned listings and actual participants.
-- The public products view must apply the underlying products RLS policies.
BEGIN;

DROP POLICY IF EXISTS "Authenticated can view freight loads"
  ON public.freight_loads;
DROP POLICY IF EXISTS "Freight participants can read their loads"
  ON public.freight_loads;

CREATE POLICY "Marketplace and freight participants can read their loads"
ON public.freight_loads
FOR SELECT
TO authenticated
USING (
  (
    status = ANY (ARRAY['open'::text, 'available'::text, 'agendado'::text])
    AND driver_id IS NULL
  )
  OR created_by = (SELECT auth.uid())
  OR driver_id = (SELECT auth.uid())
  OR supplier_id = (SELECT auth.uid())
  OR buyer_id = (SELECT auth.uid())
  OR EXISTS (
    SELECT 1
    FROM public.pre_orders AS po
    WHERE po.id = freight_loads.pre_order_id
      AND po.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1
    FROM public.orders AS o
    WHERE o.id = freight_loads.order_id
      AND o.buyer_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1
    FROM public.products AS p
    WHERE p.id = freight_loads.product_id
      AND p.user_id = (SELECT auth.uid())
  )
  OR public.is_agrilink_admin()
  OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  OR public.has_role((SELECT auth.uid()), 'support_agent'::public.app_role)
);

-- Anonymous sessions do not browse or create freight loads.
REVOKE ALL ON TABLE public.freight_loads FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.freight_loads TO authenticated;

-- Preserve public product discovery while enforcing products table RLS.
ALTER VIEW public.products_public SET (security_invoker = true);

DO $assert$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public'
      AND tablename='freight_loads'
      AND cmd='SELECT'
      AND roles @> ARRAY['authenticated']::name[]
      AND (qual IS NULL OR trim(qual)='true')
  ) THEN
    RAISE EXCEPTION 'A permissive freight_loads SELECT policy remains';
  END IF;

  IF has_table_privilege('anon','public.freight_loads','SELECT')
    OR has_table_privilege('anon','public.freight_loads','INSERT') THEN
    RAISE EXCEPTION 'Anonymous freight_loads privileges remain';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public'
      AND c.relname='products_public'
      AND coalesce(c.reloptions,'{}') @> ARRAY['security_invoker=true']
  ) THEN
    RAISE EXCEPTION 'products_public is not security_invoker';
  END IF;
END;
$assert$;

COMMIT;
