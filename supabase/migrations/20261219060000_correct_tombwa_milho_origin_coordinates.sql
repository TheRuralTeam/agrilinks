-- Corrects a confirmed coordinate mismatch for the Tombwa maize listing.
-- The stored origin was in Luanda although the product's administrative location
-- is Tombwa, Namibe. The replacement is the published urban reference point for
-- Tômbwa, not a claim that this is the exact farm gate; exact pickup GPS still
-- needs supplier confirmation.
select set_config('request.jwt.claim.role', 'service_role', true);

update public.products
set location_lat = -15.80394,
    location_lng = 11.84485,
    updated_at = now()
where id = 'fe20a515-2892-4959-865c-2b0a44a517a4'
  and municipality_id = 'tombwa'
  and province_id = 'namibe'
  and abs(location_lat - (-8.9064296)) < 0.00001
  and abs(location_lng - 13.3759996) < 0.00001;

update public.freight_loads
set origin_lat = -15.80394,
    origin_lng = 11.84485,
    origin_label = 'Tômbwa, Namibe (referência municipal; confirmar ponto exacto de recolha)',
    updated_at = now()
where product_id = 'fe20a515-2892-4959-865c-2b0a44a517a4'
  and lower(origin_label) like '%tombwa%'
  and abs(origin_lat - (-8.9064296)) < 0.00001
  and abs(origin_lng - 13.3759996) < 0.00001;

select count(*) as corrected_freight_loads
from public.freight_loads
where product_id = 'fe20a515-2892-4959-865c-2b0a44a517a4'
  and abs(origin_lat - (-15.80394)) < 0.0001
  and abs(origin_lng - 11.84485) < 0.0001;