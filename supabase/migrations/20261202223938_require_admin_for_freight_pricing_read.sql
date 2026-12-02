-- The freight pricing settings are administrative configuration.
-- Match the read permission to the existing admin-only write RPC and admin UI.

CREATE OR REPLACE FUNCTION public.get_freight_pricing_settings()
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
