do $$
declare d text;
begin
 select pg_get_functiondef('public.get_product_share_analytics(uuid)'::regprocedure) into d;
 if position('is_agrilink_admin' in d)=0 then raise exception 'PRODUCT_ANALYTICS_ADMIN_AUTH_MISSING'; end if;
 select pg_get_functiondef('public.get_agrilink_ad_analytics(uuid)'::regprocedure) into d;
 if position('is_agrilink_admin' in d)=0 then raise exception 'AD_ANALYTICS_ADMIN_AUTH_MISSING'; end if;
 if has_function_privilege('anon','public.get_agrilink_ad_analytics(uuid)','EXECUTE')
    or has_function_privilege('anon','public.get_product_share_analytics(uuid)','EXECUTE') then
   raise exception 'ANON_ANALYTICS_READ_ALLOWED';
 end if;
end $$;