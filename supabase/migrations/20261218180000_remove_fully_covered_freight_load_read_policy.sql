-- The consolidated policy already contains every predicate from the
-- legacy participant policy plus the AgriLink-admin predicate.
DROP POLICY IF EXISTS "Marketplace and freight participants can read loads" ON public.freight_loads;
