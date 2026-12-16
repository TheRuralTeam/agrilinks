-- Use the canonical AgriLink administrator predicate so delegated admin roles can read their authorized analytics.
create or replace function public.get_product_share_analytics(p_product_id uuid)
returns table (visits bigint, clicks bigint, conversions bigint, unique_visitors bigint)
language sql stable security definer set search_path = ''
as $function$
  select count(*) filter (where e.event_type='visit'),
         count(*) filter (where e.event_type='click'),
         count(*) filter (where e.event_type='conversion'),
         count(distinct e.visitor_token) filter (where e.event_type='visit')
  from public.product_share_events e
  where e.product_id=p_product_id
    and exists (select 1 from public.products p where p.id=e.product_id and (p.user_id=auth.uid() or public.is_agrilink_admin()));
$function$;
revoke all on function public.get_product_share_analytics(uuid) from public, anon;
grant execute on function public.get_product_share_analytics(uuid) to authenticated;

create or replace function public.get_agrilink_ad_analytics(p_ad_id uuid)
returns table (impressions bigint, clicks bigint, unique_visitors bigint, click_through_rate numeric)
language sql stable security definer set search_path = ''
as $function$
  select count(*) filter (where e.event_type='impression'),
         count(*) filter (where e.event_type='click'),
         count(distinct e.visitor_token),
         case when count(*) filter (where e.event_type='impression')=0 then 0::numeric
           else round(count(*) filter (where e.event_type='click')::numeric /
                      count(*) filter (where e.event_type='impression')::numeric * 100,2) end
  from public.agrilink_ad_events e
  where e.ad_id=p_ad_id and public.is_agrilink_admin();
$function$;
revoke all on function public.get_agrilink_ad_analytics(uuid) from public, anon;
grant execute on function public.get_agrilink_ad_analytics(uuid) to authenticated;
