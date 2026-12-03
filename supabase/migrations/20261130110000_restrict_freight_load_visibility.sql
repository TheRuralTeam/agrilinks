begin;

alter table public.freight_loads enable row level security;

drop policy if exists "Authenticated can view freight loads" on public.freight_loads;
drop policy if exists "Freight participants can read their loads" on public.freight_loads;
drop policy if exists "Marketplace and freight participants can read loads" on public.freight_loads;

create policy "Marketplace and freight participants can read loads"
on public.freight_loads
for select
to authenticated
using (
  (
    status in ('available', 'open', 'agendado')
    and driver_id is null
  )
  or created_by = (select auth.uid())
  or driver_id = (select auth.uid())
  or supplier_id = (select auth.uid())
  or buyer_id = (select auth.uid())
  or public.is_root_admin((select auth.uid()))
  or public.has_role((select auth.uid()), 'support_agent'::public.app_role)
  or public.has_admin_permission(
    (select auth.uid()),
    'manage_orders'::public.admin_permission
  )
  or public.has_admin_permission(
    (select auth.uid()),
    'manage_payments'::public.admin_permission
  )
  or exists (
    select 1
    from public.pre_orders po
    where po.id = freight_loads.pre_order_id
      and po.user_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.orders o
    where o.id = freight_loads.order_id
      and o.user_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.products p
    where p.id = freight_loads.product_id
      and p.user_id = (select auth.uid())
  )
);

revoke all on table public.freight_loads from public, anon, authenticated;
grant select, insert on table public.freight_loads to authenticated;

commit;
