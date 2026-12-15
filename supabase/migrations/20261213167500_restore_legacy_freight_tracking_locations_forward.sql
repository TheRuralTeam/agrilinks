-- Restore the remote legacy/mobile tracking table to the versioned schema.
-- This is not a mobile feature rollout; it preserves schema parity and lets
-- retention guards account for existing GPS evidence without deleting it.
-- The web tracking workflow remains based on freight_load_locations/history.

create table if not exists public.freight_tracking_locations (
  id bigint generated always as identity primary key,
  freight_load_id uuid not null
    references public.freight_loads(id) on delete cascade,
  driver_id uuid not null
    references auth.users(id) on delete cascade,
  latitude double precision not null
    check (latitude >= -90 and latitude <= 90),
  longitude double precision not null
    check (longitude >= -180 and longitude <= 180),
  recorded_at timestamptz not null default now()
);

create index if not exists freight_tracking_locations_load_recorded_idx
  on public.freight_tracking_locations (freight_load_id, recorded_at desc);

alter table public.freight_tracking_locations enable row level security;

drop policy if exists "Freight participants can read tracking locations"
  on public.freight_tracking_locations;

create policy "Freight participants can read tracking locations"
on public.freight_tracking_locations
for select
to authenticated
using (
  exists (
    select 1
    from public.freight_loads l
    where l.id = freight_tracking_locations.freight_load_id
      and (
        l.driver_id = (select auth.uid())
        or l.supplier_id = (select auth.uid())
        or l.buyer_id = (select auth.uid())
        or public.is_agrilink_admin()
      )
  )
);

revoke all on table public.freight_tracking_locations from public, anon, authenticated;
grant select on table public.freight_tracking_locations to authenticated;
grant all on table public.freight_tracking_locations to service_role;

notify pgrst, 'reload schema';
