-- Secure driver vehicle document onboarding and independent administrative review.
begin;

alter table public.driver_vehicles
  add column if not exists registration_document_path text,
  add column if not exists insurance_document_path text,
  add column if not exists inspection_document_path text,
  add column if not exists photo_paths text[] not null default '{}',
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists review_notes text;

create table if not exists public.driver_vehicle_reviews (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.driver_vehicles(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  previous_status text,
  new_status text not null check (new_status in ('pending_review','approved','rejected')),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists idx_driver_vehicle_reviews_vehicle_created
  on public.driver_vehicle_reviews(vehicle_id, created_at desc);

alter table public.driver_vehicle_reviews enable row level security;
revoke all on public.driver_vehicle_reviews from public, anon, authenticated;
grant select on public.driver_vehicle_reviews to authenticated;
drop policy if exists "Admins read vehicle review history" on public.driver_vehicle_reviews;
drop policy if exists "Drivers read own vehicle review history" on public.driver_vehicle_reviews;
create policy "Admins read vehicle review history"
  on public.driver_vehicle_reviews for select to authenticated
  using (public.is_agrilink_admin());
create policy "Drivers read own vehicle review history"
  on public.driver_vehicle_reviews for select to authenticated
  using (exists (
    select 1 from public.driver_vehicles v
    where v.id = driver_vehicle_reviews.vehicle_id
      and v.driver_id = (select auth.uid())
  ));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'driver-vehicle-documents',
  'driver-vehicle-documents',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict(id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Drivers upload own vehicle evidence" on storage.objects;
drop policy if exists "Drivers and admins read vehicle evidence" on storage.objects;
drop policy if exists "Drivers update own vehicle evidence" on storage.objects;
drop policy if exists "Drivers delete own vehicle evidence" on storage.objects;
drop policy if exists "Vehicle owners upload own evidence" on storage.objects;
drop policy if exists "Vehicle owners and admins read evidence" on storage.objects;
drop policy if exists "Vehicle owners delete unreferenced evidence" on storage.objects;

create policy "Vehicle owners upload own evidence"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'driver-vehicle-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  and name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/(registration|insurance|inspection|photo)-[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$'
  and exists (
    select 1 from public.driver_vehicles v
    join public.users u on u.id = v.driver_id
    where v.id::text = (storage.foldername(name))[2]
      and v.driver_id = (select auth.uid())
      and u.user_type::text = 'motorista'
  )
);

create policy "Vehicle owners and admins read evidence"
on storage.objects for select to authenticated
using (
  bucket_id = 'driver-vehicle-documents'
  and (
    public.is_agrilink_admin()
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

create policy "Vehicle owners delete unreferenced evidence"
on storage.objects for delete to authenticated
using (
  bucket_id = 'driver-vehicle-documents'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.driver_vehicles v
    where v.id::text = (storage.foldername(name))[2]
      and v.driver_id = (select auth.uid())
      and not (
        v.registration_document_path = storage.objects.name
        or v.insurance_document_path = storage.objects.name
        or v.inspection_document_path = storage.objects.name
        or storage.objects.name = any(v.photo_paths)
      )
  )
);

create or replace function public.reopen_driver_vehicle_review_on_owner_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_agrilink_admin() then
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
revoke all on function public.reopen_driver_vehicle_review_on_owner_change() from public, anon, authenticated;
drop trigger if exists reopen_driver_vehicle_review_on_owner_change on public.driver_vehicles;
create trigger reopen_driver_vehicle_review_on_owner_change
before update on public.driver_vehicles
for each row execute function public.reopen_driver_vehicle_review_on_owner_change();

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
begin
  if v_actor is null or not public.is_agrilink_admin() then
    raise exception 'Only an authorized administrator can review vehicles' using errcode = '42501';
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
      or exists (
        select 1 from unnest(v_vehicle.photo_paths) p(path)
        where not exists (select 1 from storage.objects o where o.bucket_id='driver-vehicle-documents' and o.name=p.path)
      ) then
      raise exception 'One or more vehicle evidence files are missing from private Storage' using errcode = '23514';
    end if;
    if v_vehicle.registration_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/registration-[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$')
      or v_vehicle.insurance_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/insurance-[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$')
      or v_vehicle.inspection_document_path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/inspection-[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$')
      or exists (select 1 from unnest(v_vehicle.photo_paths) p(path)
        where p.path !~ ('^' || v_vehicle.driver_id::text || '/' || v_vehicle.id::text || '/photo-[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')) then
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

-- Direct freight acceptance must require explicit administrative approval, not merely absence of rejection.
do $vehicle_gate$
declare
  v_definition text;
begin
  v_definition := pg_get_functiondef('public.accept_freight_load(uuid,uuid,boolean)'::regprocedure);
  if position('dv.verification_status <> ''rejected''' in v_definition) > 0 then
    v_definition := replace(v_definition, 'dv.verification_status <> ''rejected''', 'dv.verification_status = ''approved''');
    execute v_definition;
  elsif position('dv.verification_status = ''approved''' in v_definition) = 0 then
    raise exception 'Could not safely identify vehicle approval predicate in accept_freight_load';
  end if;
end;
$vehicle_gate$;

commit;
