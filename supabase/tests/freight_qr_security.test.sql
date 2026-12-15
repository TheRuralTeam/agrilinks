\set ON_ERROR_STOP on
insert into public.freight_loads(
 id,buyer_id,created_by,driver_id,supplier_id,qr_token,product_name,weight_kg,
 origin_label,destination_label,pickup_date,offered_price,currency,status
) values(
 '30000000-0000-4000-8000-000000000061',
 '30000000-0000-4000-8000-000000000062',
 '30000000-0000-4000-8000-000000000063',
 '30000000-0000-4000-8000-000000000064',
 '30000000-0000-4000-8000-000000000065',
 'private-qr-capability-token','Milho','1000','Huambo','Luanda',current_date,50000,'AOA','accepted'
);
do $privileges$
begin
 if has_table_privilege('authenticated','public.freight_loads','SELECT')
   or has_column_privilege('authenticated','public.freight_loads','qr_token','SELECT')
   or has_column_privilege('anon','public.freight_loads','qr_token','SELECT') then
  raise exception 'QR token remains directly readable';
 end if;
 if not has_column_privilege('authenticated','public.freight_loads','id','SELECT')
   or not has_column_privilege('authenticated','public.freight_loads','accepted_at','SELECT')
   or not has_column_privilege('authenticated','public.freight_loads','buyer_quote_approved','SELECT') then
  raise exception 'Safe freight columns are not readable';
 end if;
 if has_function_privilege('anon','public.get_freight_load_qr_details_by_id(uuid)','EXECUTE')
   or not has_function_privilege('authenticated','public.get_freight_load_qr_details_by_id(uuid)','EXECUTE') then
  raise exception 'Freight QR scan RPC ACL is incorrect';
 end if;
end
$privileges$;

select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000064',false);
do $participant$
begin
 if (select count(*) from public.get_freight_load_qr_details_by_id('30000000-0000-4000-8000-000000000061')) <> 1 then
  raise exception 'Authorized driver could not scan freight load by ID';
 end if;
end
$participant$;

select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000099',false);
do $outsider$
begin
 if (select count(*) from public.get_freight_load_qr_details_by_id('30000000-0000-4000-8000-000000000061')) <> 0 then
  raise exception 'Unrelated user received freight QR details';
 end if;
end
$outsider$;
