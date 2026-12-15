-- Restores the GPS history contract and makes offline sample retries idempotent.
-- This migration is forward-only. It does not backfill, delete or rewrite GPS history.

create table if not exists public.freight_load_location_history (
  id uuid primary key default gen_random_uuid(),
  freight_load_id uuid not null references public.freight_loads(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  accuracy_m double precision,
  speed_mps double precision,
  heading_deg double precision,
  recorded_at timestamptz not null default now(),
  client_sample_id uuid,
  constraint freight_load_location_history_latitude_check
    check (latitude between -90 and 90),
  constraint freight_load_location_history_longitude_check
    check (longitude between -180 and 180),
  constraint freight_load_location_history_accuracy_check
    check (accuracy_m is null or accuracy_m between 0 and 100000),
  constraint freight_load_location_history_speed_check
    check (speed_mps is null or speed_mps between 0 and 100),
  constraint freight_load_location_history_heading_check
    check (heading_deg is null or heading_deg >= 0 and heading_deg < 360)
);

alter table public.freight_load_location_history
  add column if not exists client_sample_id uuid;

create unique index if not exists freight_load_location_history_client_sample_uidx
  on public.freight_load_location_history (client_sample_id)
  where client_sample_id is not null;

-- Preserve the time at which a sample was captured, separately from the server
-- timestamp maintained by freight_location_recorded_at.
alter table public.freight_load_locations
  add column if not exists sampled_at timestamptz;

update public.freight_load_locations
set sampled_at = recorded_at
where sampled_at is null;

alter table public.freight_load_locations
  alter column sampled_at set default now(),
  alter column sampled_at set not null;

create index if not exists freight_load_location_history_load_recorded_idx
  on public.freight_load_location_history (freight_load_id, recorded_at desc);

alter table public.freight_load_location_history enable row level security;

drop policy if exists "Freight parties can view GPS history" on public.freight_load_location_history;
create policy "Freight parties can view GPS history"
  on public.freight_load_location_history
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.freight_loads as load
      where load.id = freight_load_location_history.freight_load_id
        and (
          load.created_by = (select auth.uid())
          or load.driver_id = (select auth.uid())
          or load.supplier_id = (select auth.uid())
          or load.buyer_id = (select auth.uid())
          or public.is_agrilink_admin()
        )
    )
  );

revoke all on public.freight_load_location_history from public, anon, authenticated;
grant select on public.freight_load_location_history to authenticated;

create or replace function public.record_freight_load_location_sample(
  p_freight_load_id uuid,
  p_sample_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m double precision,
  p_speed_mps double precision,
  p_heading_deg double precision,
  p_sampled_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_history_id uuid;
  v_existing public.freight_load_location_history%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.freight_loads as load
    where load.id = p_freight_load_id
      and load.driver_id = auth.uid()
      and load.status = 'in_transit'
  ) then
    raise exception 'Only the assigned driver can share location while the load is in transit'
      using errcode = '42501';
  end if;

  if p_sample_id is null or p_sampled_at is null then
    raise exception 'A stable sample ID and capture timestamp are required'
      using errcode = '22023';
  end if;

  if p_latitude is null or p_longitude is null
    or p_latitude < -90 or p_latitude > 90
    or p_longitude < -180 or p_longitude > 180 then
    raise exception 'Invalid GPS coordinates' using errcode = '22023';
  end if;

  if p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 100000) then
    raise exception 'Invalid GPS accuracy' using errcode = '22023';
  end if;

  if p_speed_mps is not null and (p_speed_mps < 0 or p_speed_mps > 100) then
    raise exception 'Invalid GPS speed' using errcode = '22023';
  end if;

  if p_heading_deg is not null and (p_heading_deg < 0 or p_heading_deg >= 360) then
    raise exception 'Invalid GPS heading' using errcode = '22023';
  end if;

  if p_sampled_at > now() + interval '5 minutes' then
    raise exception 'GPS sample timestamp is too far in the future'
      using errcode = '22023';
  end if;

  insert into public.freight_load_location_history (
    freight_load_id,
    latitude,
    longitude,
    accuracy_m,
    speed_mps,
    heading_deg,
    recorded_at,
    client_sample_id
  )
  values (
    p_freight_load_id,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_speed_mps,
    p_heading_deg,
    p_sampled_at,
    p_sample_id
  )
  on conflict (client_sample_id) where client_sample_id is not null
  do nothing
  returning id into v_history_id;

  if v_history_id is null then
    select *
      into v_existing
    from public.freight_load_location_history
    where client_sample_id = p_sample_id;

    if not found
      or v_existing.freight_load_id is distinct from p_freight_load_id
      or v_existing.latitude is distinct from p_latitude
      or v_existing.longitude is distinct from p_longitude
      or v_existing.accuracy_m is distinct from p_accuracy_m
      or v_existing.speed_mps is distinct from p_speed_mps
      or v_existing.heading_deg is distinct from p_heading_deg
      or v_existing.recorded_at is distinct from p_sampled_at then
      raise exception 'GPS sample ID was already used with different data'
        using errcode = '22023';
    end if;

    v_history_id := v_existing.id;
  end if;

  insert into public.freight_load_locations (
    freight_load_id,
    latitude,
    longitude,
    accuracy_m,
    speed_mps,
    heading_deg,
    sampled_at
  )
  values (
    p_freight_load_id,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    p_speed_mps,
    p_heading_deg,
    p_sampled_at
  )
  on conflict (freight_load_id) do update
  set latitude = excluded.latitude,
      longitude = excluded.longitude,
      accuracy_m = excluded.accuracy_m,
      speed_mps = excluded.speed_mps,
      heading_deg = excluded.heading_deg,
      sampled_at = excluded.sampled_at
  where public.freight_load_locations.sampled_at <= excluded.sampled_at;

  return v_history_id;
end;
$function$;

revoke all on function public.record_freight_load_location_sample(
  uuid, uuid, double precision, double precision, double precision,
  double precision, double precision, timestamptz
) from public, anon, service_role;

grant execute on function public.record_freight_load_location_sample(
  uuid, uuid, double precision, double precision, double precision,
  double precision, double precision, timestamptz
) to authenticated;
