\set ON_ERROR_STOP on
insert into public.users(id) values
 ('40000000-0000-4000-8000-000000000071'),
 ('40000000-0000-4000-8000-000000000072'),
 ('40000000-0000-4000-8000-000000000073');
insert into public.driver_vehicles(id,driver_id,verification_status,is_active)
values ('40000000-0000-4000-8000-000000000074','40000000-0000-4000-8000-000000000072','approved',true);
insert into public.pre_orders(id,payment_status)
values ('40000000-0000-4000-8000-000000000075','paid');
insert into public.freight_loads(
 id,created_by,driver_id,supplier_id,buyer_id,vehicle_id,pre_order_id,driver_quote_status,status,weight_kg
) values (
 '40000000-0000-4000-8000-000000000076',
 '40000000-0000-4000-8000-000000000073',
 '40000000-0000-4000-8000-000000000072',
 '40000000-0000-4000-8000-000000000071',
 '40000000-0000-4000-8000-000000000073',
 '40000000-0000-4000-8000-000000000074',
 '40000000-0000-4000-8000-000000000075',
 'approved','at_pickup',1000
);
insert into public.freight_loads(
 id,created_by,driver_id,supplier_id,buyer_id,vehicle_id,pre_order_id,driver_quote_status,status,weight_kg
) values (
 '40000000-0000-4000-8000-000000000077',
 '40000000-0000-4000-8000-000000000073',
 '40000000-0000-4000-8000-000000000072',
 '40000000-0000-4000-8000-000000000071',
 '40000000-0000-4000-8000-000000000073',
 '40000000-0000-4000-8000-000000000074',
 '40000000-0000-4000-8000-000000000075',
 'approved','at_pickup',500
);
insert into public.freight_loads(
 id,created_by,driver_id,supplier_id,buyer_id,vehicle_id,pre_order_id,driver_quote_status,status,weight_kg
) values (
 '40000000-0000-4000-8000-000000000080',
 '40000000-0000-4000-8000-000000000073',
 '40000000-0000-4000-8000-000000000072',
 '40000000-0000-4000-8000-000000000071',
 '40000000-0000-4000-8000-000000000073',
 '40000000-0000-4000-8000-000000000074',
 '40000000-0000-4000-8000-000000000075',
 'approved','accepted',250
);

select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000071',false);
set role authenticated;
insert into storage.objects(bucket_id,name,owner_id) values
 ('freight-handover-evidence','40000000-0000-4000-8000-000000000076/40000000-0000-4000-8000-000000000071/photo.jpg','40000000-0000-4000-8000-000000000071'),
 ('freight-handover-evidence','40000000-0000-4000-8000-000000000076/40000000-0000-4000-8000-000000000071/signature.png','40000000-0000-4000-8000-000000000071');
select public.submit_supplier_handover_evidence(
 '40000000-0000-4000-8000-000000000076','Motorista Teste',1000,'Carga íntegra',
 '40000000-0000-4000-8000-000000000076/40000000-0000-4000-8000-000000000071/photo.jpg',
 '40000000-0000-4000-8000-000000000076/40000000-0000-4000-8000-000000000071/signature.png',
 -12.5,13.4,8
);
reset role;

do $supplier_assert$
begin
 if not exists(select 1 from public.freight_handover_evidence where freight_load_id='40000000-0000-4000-8000-000000000076' and supplier_id='40000000-0000-4000-8000-000000000071') then
  raise exception 'Supplier handover evidence was not persisted';
 end if;
 if (select supplier_handover_confirmed_at from public.freight_loads where id='40000000-0000-4000-8000-000000000076') is null then
  raise exception 'Supplier handover timestamp was not recorded';
 end if;
end
$supplier_assert$;

select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000072',false);
set role authenticated;
select public.confirm_supplier_handover_receipt('40000000-0000-4000-8000-000000000076');
select public.advance_freight_load_status('40000000-0000-4000-8000-000000000080','at_pickup');
select public.record_freight_load_location_batch(
 '40000000-0000-4000-8000-000000000076',
 '40000000-0000-4000-8000-000000000078',
 jsonb_build_array(jsonb_build_object(
  'client_event_id','40000000-0000-4000-8000-000000000079',
  'device_sequence',1,'captured_at',now() - interval '10 seconds',
  'latitude',-12.5,'longitude',13.4,'accuracy_m',8,'speed_mps',3,'heading_deg',180
 ))
);
select public.record_freight_load_location_batch(
 '40000000-0000-4000-8000-000000000076',
 '40000000-0000-4000-8000-000000000078',
 jsonb_build_array(jsonb_build_object(
  'client_event_id','40000000-0000-4000-8000-000000000079',
  'device_sequence',1,'captured_at',now() - interval '10 seconds',
  'latitude',-12.5,'longitude',13.4,'accuracy_m',8,'speed_mps',3,'heading_deg',180
 ))
);
select public.advance_freight_load_status('40000000-0000-4000-8000-000000000076','delivered');
reset role;

do $legacy_rpc_assert$
begin
 if not has_function_privilege('authenticated','public.confirm_freight_handover(uuid)','EXECUTE')
   or has_function_privilege('anon','public.confirm_freight_handover(uuid)','EXECUTE') then
  raise exception 'Legacy handover endpoint must remain authenticated-only and fail closed';
 end if;
end
$legacy_rpc_assert$;

select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000071',false);
set role authenticated;
do $legacy_fail_closed$
begin
 begin
  perform public.confirm_freight_handover('40000000-0000-4000-8000-000000000076');
  raise exception 'Legacy timestamp-only handover unexpectedly succeeded';
 exception when insufficient_privilege then
  if sqlerrm <> 'SUPPLIER_HANDOVER_EVIDENCE_REQUIRED' then raise; end if;
 end;
end
$legacy_fail_closed$;
reset role;

do $legacy_timestamp_assert$
begin
 if (select supplier_handover_confirmed_at from public.freight_loads where id='40000000-0000-4000-8000-000000000076') is null then
  raise exception 'Evidence-backed handover timestamp was unexpectedly removed';
 end if;
end
$legacy_timestamp_assert$;

do $driver_assert$
begin
 if (select status from public.freight_loads where id='40000000-0000-4000-8000-000000000076') <> 'delivered'
   or (select driver_delivery_confirmed_at from public.freight_loads where id='40000000-0000-4000-8000-000000000076') is null then
  raise exception 'Verified driver could not complete the delivery transition';
 end if;
 if (select status from public.freight_loads where id='40000000-0000-4000-8000-000000000080') <> 'at_pickup' then
  raise exception 'Verified driver could not register arrival at pickup';
 end if;
 if not exists(select 1 from public.freight_load_events where freight_load_id='40000000-0000-4000-8000-000000000080' and event_type='driver_pickup') then
  raise exception 'Pickup event type was not mapped to the freight event contract';
 end if;
 if (select count(*) from public.freight_load_location_history where freight_load_id='40000000-0000-4000-8000-000000000076') <> 1 then
  raise exception 'Offline GPS batch is not idempotent';
 end if;
 if (select captured_at from public.freight_load_locations where freight_load_id='40000000-0000-4000-8000-000000000076') is null then
  raise exception 'Latest GPS position was not updated';
 end if;
 if has_function_privilege('authenticated','public.confirm_supplier_handover(uuid)','EXECUTE') then
  raise exception 'Timestamp-only handover RPC remains callable';
 end if;
end
$driver_assert$;

do $guard_assert$
begin
 begin
  update public.freight_loads set status='in_transit' where id='40000000-0000-4000-8000-000000000077';
  raise exception 'Freight load entered transit without handover evidence';
 exception when sqlstate '42501' then
  if sqlerrm <> 'Supplier handover receipt and driver acknowledgement are required before transport' then
   raise;
  end if;
 end;
end
$guard_assert$;
