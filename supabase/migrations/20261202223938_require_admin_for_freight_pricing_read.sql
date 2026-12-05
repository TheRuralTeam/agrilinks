-- Freight pricing settings are administrative configuration.
-- This RPC's OUT row type evolved; PostgreSQL cannot change RETURNS TABLE
-- through CREATE OR REPLACE. Drop the exact zero-argument signature first.
-- No CASCADE: if a database object depends on this RPC, fail visibly rather
-- than silently removing that dependency.
DROP FUNCTION IF EXISTS public.get_freight_pricing_settings();

CREATE FUNCTION public.get_freight_pricing_settings()
RETURNS TABLE(
  rate_per_km_per_100kg numeric,
  updated_at timestamptz,
  base_fare_kz numeric,
  rate_per_km_kz numeric,
  rate_per_100kg_kz numeric,
  category_multipliers jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
    OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only an administrator can read freight pricing settings'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    settings.rate_per_km_per_100kg,
    settings.updated_at,
    settings.base_fare_kz,
    settings.rate_per_km_kz,
    settings.rate_per_100kg_kz,
    settings.category_multipliers
  FROM public.freight_pricing_settings AS settings
  WHERE settings.id = TRUE;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_freight_pricing_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_freight_pricing_settings() TO authenticated;
