-- Align vehicle review access with the admin dashboard's manage_users permission.
-- One authorized administrator can approve/reject a vehicle; no second approval is required.
begin;

drop policy if exists "Admins can manage driver vehicles" on public.driver_vehicles;
create policy "Admins can manage driver vehicles"
  on public.driver_vehicles for all to authenticated
  using (public.has_admin_permission((select auth.uid()), 'manage_users'::public.admin_permission))
  with check (public.has_admin_permission((select auth.uid()), 'manage_users'::public.admin_permission));

drop policy if exists "Admins read vehicle review history" on public.driver_vehicle_reviews;
create policy "Admins read vehicle review history"
  on public.driver_vehicle_reviews for select to authenticated
  using (public.has_admin_permission((select auth.uid()), 'manage_users'::public.admin_permission));

drop policy if exists "Vehicle owners and admins read evidence" on storage.objects;
create policy "Vehicle owners and admins read evidence"
on storage.objects for select to authenticated
using (
  bucket_id = 'driver-vehicle-documents'
  and (
    public.has_admin_permission((select auth.uid()), 'manage_users'::public.admin_permission)
    or (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and exists (
        select 1 from public.driver_vehicles v
        where v.id::text = (storage.foldername(name))[2]
          and v.driver_id = (select auth.uid())
      )
    )
  )
);

create or replace function public.protect_driver_vehicle_admin_fields()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    if coalesce(auth.role(), '') = 'service_role' then return new; end if;
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if public.has_admin_permission(auth.uid(), 'manage_users'::public.admin_permission) then
    return new;
  end if;
  if auth.uid() is distinct from old.driver_id
    or new.id is distinct from old.id
    or new.driver_id is distinct from old.driver_id
    or new.created_at is distinct from old.created_at
    or new.is_active is distinct from old.is_active
    or new.verification_status is distinct from old.verification_status
    or new.reviewed_at is distinct from old.reviewed_at
    or new.reviewed_by is distinct from old.reviewed_by
    or new.review_notes is distinct from old.review_notes then
    raise exception 'Drivers cannot change vehicle ownership, activation or administrative review fields'
      using errcode = '42501';
  end if;
  new.verification_status := 'pending_review';
  return new;
end;
$$;

create or replace function public.reopen_driver_vehicle_review_on_owner_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null
    and not public.has_admin_permission(auth.uid(), 'manage_users'::public.admin_permission) then
    if new.driver_id is distinct from auth.uid() or old.driver_id is distinct from auth.uid() then
      raise exception 'Vehicle ownership cannot be changed by a driver' using errcode = '42501';
    end if;
    new.verification_status := 'pending_review';
    new.reviewed_at := null;
    new.reviewed_by := null;
    new.review_notes := null;
  end if;
  return new;
end;
$$;

create or replace function public.review_driver_vehicle(
  p_vehicle_id uuid, p_status text, p_notes text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_vehicle public.driver_vehicles%rowtype;
  v_previous text;
begin
  if v_actor is null or not public.has_admin_permission(v_actor, 'manage_users'::public.admin_permission) then
    raise exception 'Only an administrator with manage_users permission can review vehicles' using errcode = '42501';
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

  select * into v_vehicle from public.driver_vehicles where id = p_vehicle_id for update;
  if not found then raise exception 'Vehicle not found' using errcode = 'P0002'; end if;
  if v_vehicle.driver_id = v_actor then
    raise exception 'A vehicle owner cannot review their own vehicle' using errcode = '42501';
  end if;

  v_previous := v_vehicle.verification_status;
  if p_status = 'approved' then
    if v_vehicle.registration_document_path is null
      or v_vehicle.insurance_document_path is null
      or v_vehicle.inspection_document_path is null
      or cardinality(v_vehicle.photo_paths) < 1
      or cardinality(v_vehicle.photo_paths) > 6 then
      raise exception 'Vehicle registration, insurance, inspection and at least one photo are required' using errcode = '23514';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=v_vehicle.registration_document_path)
      or not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=v_vehicle.insurance_document_path)
      or not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=v_vehicle.inspection_document_path)
      or exists (select 1 from unnest(v_vehicle.photo_paths) p(path)
        where not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=p.path)) then
      raise exception 'One or more vehicle evidence files are missing from private Storage' using errcode = '23514';
    end if;
    if v_vehicle.registration_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/registration-[0-9a-f-]{36}\\.(jpg|jpeg|png|webp|pdf)$')
      or v_vehicle.insurance_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/insurance-[0-9a-f-]{36}\\.(jpg|jpeg|png|webp|pdf)$')
      or v_vehicle.inspection_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/inspection-[0-9a-f-]{36}\\.(jpg|jpeg|png|webp|pdf)$')
      or exists (select 1 from unnest(v_vehicle.photo_paths) p(path)
        where p.path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/photo-[0-9a-f-]{36}\\.(jpg|jpeg|png|webp)$')) then
      raise exception 'Vehicle evidence paths do not match the owner and vehicle' using errcode = '23514';
    end if;
    if not v_vehicle.brakes_ok or not v_vehicle.tires_ok or not v_vehicle.lights_ok
      or v_vehicle.body_condition = 'needs_attention'
      or v_vehicle.inspection_valid_until is null or v_vehicle.inspection_valid_until < current_date
      or v_vehicle.insurance_valid_until is null or v_vehicle.insurance_valid_until < current_date
      or v_vehicle.maintenance_valid_until is null or v_vehicle.maintenance_valid_until < current_date then
      raise exception 'Vehicle safety checks, inspection, insurance and maintenance must be valid' using errcode = '23514';
    end if;
  end if;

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
