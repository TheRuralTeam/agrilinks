\set ON_ERROR_STOP on
insert into public.users(id,user_type) values
 ('00000000-0000-4000-8000-000000000001','motorista'),
 ('00000000-0000-4000-8000-000000000002','admin');
insert into auth.users(id) values
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002');
insert into public.driver_vehicles(
 id,driver_id,vehicle_type,make,model,plate_number,color,manufacture_year,capacity_kg,
 condition_notes,brakes_ok,tires_ok,lights_ok,body_condition,registration_document_number,
 inspection_valid_until,insurance_valid_until,maintenance_valid_until,verification_status
) values (
 '10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',
 'Camião','Marca','Modelo','LD-12-34-AB','Azul',2020,10000,'Veículo em boas condições gerais.',true,true,true,'good','DOC-001',
 current_date+30,current_date+30,current_date+30,'pending_review'
);
insert into storage.objects(bucket_id,name) values
 ('driver-vehicle-documents','00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/registration-30000000-0000-4000-8000-000000000001.pdf'),
 ('driver-vehicle-documents','00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/insurance-30000000-0000-4000-8000-000000000002.pdf'),
 ('driver-vehicle-documents','00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/inspection-30000000-0000-4000-8000-000000000003.pdf');
update public.driver_vehicles set
 registration_document_path='00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/registration-30000000-0000-4000-8000-000000000001.pdf',
 insurance_document_path='00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/insurance-30000000-0000-4000-8000-000000000002.pdf',
 inspection_document_path='00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/inspection-30000000-0000-4000-8000-000000000003.pdf',
 photo_paths=array[]::text[]
where id='10000000-0000-4000-8000-000000000001';

-- One administrator distinct from the owner completes the review without any vehicle photo; no second approval is required.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
select set_config('test.is_admin','true',false);
select public.review_driver_vehicle('10000000-0000-4000-8000-000000000001','approved','Documentos verificados');
do $$
begin
 if (select verification_status from public.driver_vehicles where id='10000000-0000-4000-8000-000000000001') <> 'approved' then
  raise exception 'vehicle approval was not persisted';
 end if;
 if (select count(*) from public.driver_vehicle_reviews where vehicle_id='10000000-0000-4000-8000-000000000001') <> 1 then
  raise exception 'vehicle review audit event was not persisted';
 end if;
 if coalesce(current_setting('app.driver_vehicle_review_rpc',true),'') = 'on' then
  raise exception 'audited review bypass leaked beyond the RPC update';
 end if;
 begin
  update public.driver_vehicles set verification_status='rejected'
  where id='10000000-0000-4000-8000-000000000001';
  raise exception 'direct admin review state mutation unexpectedly succeeded';
 exception when insufficient_privilege then
  null;
 end;
 if position('dv.verification_status = ''approved''' in pg_get_functiondef('public.accept_freight_load(uuid,uuid,boolean)'::regprocedure))=0 then
  raise exception 'freight acceptance does not require approved vehicle';
 end if;
end $$;

-- An owner edit always reopens review and clears the previous decision.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('test.is_admin','false',false);
update public.driver_vehicles set make='Nova Marca' where id='10000000-0000-4000-8000-000000000001';
do $$
begin
 if (select verification_status from public.driver_vehicles where id='10000000-0000-4000-8000-000000000001') <> 'pending_review'
  or (select reviewed_at from public.driver_vehicles where id='10000000-0000-4000-8000-000000000001') is not null
  or (select reviewed_by from public.driver_vehicles where id='10000000-0000-4000-8000-000000000001') is not null then
  raise exception 'owner update did not reopen vehicle review';
 end if;
end $$;

-- A driver cannot approve their own vehicle.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select set_config('test.is_admin','true',false);
do $$
begin
 begin
  perform public.review_driver_vehicle('10000000-0000-4000-8000-000000000001','approved','Self approval');
  raise exception 'vehicle owner unexpectedly reviewed their own vehicle';
 exception when insufficient_privilege then null;
 end;
end $$;

-- Only authenticated users may invoke the review RPC; authorization is enforced in its body.
do $acl$
begin
 if has_function_privilege('anon','public.review_driver_vehicle(uuid,text,text)','EXECUTE')
   or not has_function_privilege('authenticated','public.review_driver_vehicle(uuid,text,text)','EXECUTE')
   or has_function_privilege('anon','public.reopen_driver_vehicle_review_on_owner_change()','EXECUTE')
   or has_function_privilege('authenticated','public.reopen_driver_vehicle_review_on_owner_change()','EXECUTE') then
   raise exception 'Vehicle review function ACLs are not restricted';
 end if;
end $acl$;
