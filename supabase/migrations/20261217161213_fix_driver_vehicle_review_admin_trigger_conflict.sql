-- Fix the mismatch between manage_users administrators and the legacy vehicle-owner trigger.
-- Administrative decisions remain RPC-only and audited; owner edits still reopen review.
begin;

create or replace function public.reopen_driver_vehicle_review_on_owner_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_is_admin boolean := false;
  v_review_rpc boolean := coalesce(current_setting('app.driver_vehicle_review_rpc', true), '') = 'on';
begin
  if v_actor is null then
    return new;
  end if;

  v_is_admin :=
    public.has_admin_permission(v_actor, 'manage_users'::public.admin_permission)
    or public.is_root_admin(v_actor)
    or public.is_agrilink_admin();

  if v_is_admin then
    if (
      new.verification_status is distinct from old.verification_status
      or new.reviewed_at is distinct from old.reviewed_at
      or new.reviewed_by is distinct from old.reviewed_by
      or new.review_notes is distinct from old.review_notes
    ) and not v_review_rpc then
      raise exception 'Vehicle review state can only be changed through the audited review RPC'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.driver_id is distinct from v_actor or old.driver_id is distinct from v_actor then
    raise exception 'Vehicle ownership cannot be changed by a driver'
      using errcode = '42501';
  end if;

  -- Any driver-side edit invalidates the previous vehicle review.
  new.verification_status := 'pending_review';
  new.reviewed_at := null;
  new.reviewed_by := null;
  new.review_notes := null;
  return new;
end;
$$;

revoke all on function public.reopen_driver_vehicle_review_on_owner_change() from public, anon, authenticated;

create or replace function public.review_driver_vehicle(
  p_vehicle_id uuid,
  p_status text,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_vehicle public.driver_vehicles%rowtype;
  v_previous text;
  v_previous_review_rpc_setting text := coalesce(current_setting('app.driver_vehicle_review_rpc', true), '');
begin
  if v_actor is null
    or not public.has_admin_permission(v_actor, 'manage_users'::public.admin_permission) then
    raise exception 'Only an administrator with manage_users permission can review vehicles'
      using errcode = '42501';
  end if;
  if p_vehicle_id is null then
    raise exception 'Vehicle identifier is required' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('pending_review','approved','rejected') then
    raise exception 'Invalid vehicle review status' using errcode = '22023';
  end if;
  if p_notes is not null and length(btrim(p_notes)) > 1000 then
    raise exception 'Review notes exceed the maximum length' using errcode = '22023';
  end if;
  if p_status = 'rejected' and length(btrim(coalesce(p_notes,''))) < 5 then
    raise exception 'A rejection reason is required' using errcode = '22023';
  end if;

  select * into v_vehicle
  from public.driver_vehicles
  where id = p_vehicle_id
  for update;
  if not found then
    raise exception 'Vehicle not found' using errcode = 'P0002';
  end if;
  if v_vehicle.driver_id = v_actor then
    raise exception 'A vehicle owner cannot review their own vehicle' using errcode = '42501';
  end if;

  v_previous := v_vehicle.verification_status;

  if p_status = 'approved' then
    if v_vehicle.registration_document_path is null
      or v_vehicle.insurance_document_path is null
      or v_vehicle.inspection_document_path is null
      or coalesce(cardinality(v_vehicle.photo_paths), 0) > 6 then
      raise exception 'Não é possível aprovar: são obrigatórios os documentos de registo, seguro e inspecção; o máximo é seis fotografias.'
        using errcode = '23514';
    end if;

    if not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=v_vehicle.registration_document_path)
      or not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=v_vehicle.insurance_document_path)
      or not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=v_vehicle.inspection_document_path)
      or exists (
        select 1 from unnest(coalesce(v_vehicle.photo_paths, array[]::text[])) p(path)
        where not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=p.path)
      ) then
      raise exception 'Não é possível aprovar: um ou mais ficheiros de prova não existem no armazenamento privado.'
        using errcode = '23514';
    end if;

    if v_vehicle.registration_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/registration-[0-9a-f-]{36}[.](jpg|jpeg|png|webp|pdf)$')
      or v_vehicle.insurance_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/insurance-[0-9a-f-]{36}[.](jpg|jpeg|png|webp|pdf)$')
      or v_vehicle.inspection_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/inspection-[0-9a-f-]{36}[.](jpg|jpeg|png|webp|pdf)$')
      or exists (
        select 1 from unnest(coalesce(v_vehicle.photo_paths, array[]::text[])) p(path)
        where p.path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/photo-[0-9a-f-]{36}[.](jpg|jpeg|png|webp)$')
      ) then
      raise exception 'Não é possível aprovar: o caminho de um ou mais documentos não corresponde ao motorista e ao veículo.'
        using errcode = '23514';
    end if;

    if not v_vehicle.brakes_ok or not v_vehicle.tires_ok or not v_vehicle.lights_ok
      or v_vehicle.body_condition = 'needs_attention'
      or v_vehicle.inspection_valid_until is null or v_vehicle.inspection_valid_until < current_date
      or v_vehicle.insurance_valid_until is null or v_vehicle.insurance_valid_until < current_date
      or v_vehicle.maintenance_valid_until is null or v_vehicle.maintenance_valid_until < current_date then
      raise exception 'Não é possível aprovar: os requisitos de segurança, inspecção, seguro e manutenção têm de estar válidos.'
        using errcode = '23514';
    end if;
  end if;

  perform set_config('app.driver_vehicle_review_rpc', 'on', true);

  update public.driver_vehicles
  set verification_status = p_status,
      reviewed_at = case when p_status = 'pending_review' then null else now() end,
      reviewed_by = case when p_status = 'pending_review' then null else v_actor end,
      review_notes = nullif(btrim(coalesce(p_notes,'')), ''),
      updated_at = now()
  where id = p_vehicle_id;

  insert into public.driver_vehicle_reviews(vehicle_id,actor_id,previous_status,new_status,notes)
  values (p_vehicle_id,v_actor,v_previous,p_status,nullif(btrim(coalesce(p_notes,'')), ''));

  return p_vehicle_id;
end;
$$;

revoke all on function public.review_driver_vehicle(uuid,text,text) from public, anon;
grant execute on function public.review_driver_vehicle(uuid,text,text) to authenticated;

commit;
