-- Restore the remote freight settlement contract to the migration history.
-- The live table is empty in the audited snapshot, but admin operations and
-- create_freight_settlement_if_ready() still depend on this legacy ledger.
-- This migration restores the schema only; it does not create or pay settlements.

create table if not exists public.freight_settlements (
  id uuid primary key default gen_random_uuid(),
  freight_load_id uuid not null unique
    references public.freight_loads(id) on delete restrict,
  driver_id uuid not null
    references auth.users(id) on delete restrict,
  currency text not null default 'Kz',
  gross_amount numeric not null check (gross_amount > 0),
  agrilink_commission numeric not null check (agrilink_commission >= 0),
  driver_amount numeric not null check (driver_amount >= 0),
  status text not null default 'awaiting_manual_payout'
    check (status in ('awaiting_manual_payout', 'paid', 'cancelled')),
  confirmed_at timestamptz not null default now(),
  paid_at timestamptz,
  payout_reference text,
  paid_by uuid references auth.users(id) on delete set null
);

alter table public.freight_settlements enable row level security;

drop policy if exists "AgriLink admins can update freight settlements"
  on public.freight_settlements;
create policy "AgriLink admins can update freight settlements"
on public.freight_settlements
for update
to authenticated
using (public.is_agrilink_admin())
with check (public.is_agrilink_admin());

drop policy if exists "Freight participants can read settlements"
  on public.freight_settlements;
create policy "Freight participants can read settlements"
on public.freight_settlements
for select
to authenticated
using (
  exists (
    select 1
    from public.freight_loads l
    where l.id = freight_settlements.freight_load_id
      and (
        l.driver_id = (select auth.uid())
        or l.supplier_id = (select auth.uid())
        or l.buyer_id = (select auth.uid())
        or public.is_agrilink_admin()
      )
  )
);

revoke all on table public.freight_settlements from public, anon, authenticated;
grant select, update on table public.freight_settlements to authenticated;
grant all on table public.freight_settlements to service_role;

notify pgrst, 'reload schema';
