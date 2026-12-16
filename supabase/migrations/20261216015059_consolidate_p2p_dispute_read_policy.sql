begin;

drop policy if exists "Assigned support agents can view P2P disputes" on public.p2p_disputes;
drop policy if exists "P2P disputes view support and finance reviewers" on public.p2p_disputes;
drop policy if exists "P2P disputes view participants or admin" on public.p2p_disputes;

create policy "P2P disputes view authorized case actors"
on public.p2p_disputes
for select
to authenticated
using (
  opened_by = (select auth.uid())
  or exists (
    select 1
    from public.p2p_orders o
    left join public.p2p_beneficiaries b on b.id = o.beneficiary_id
    where o.id = p2p_disputes.p2p_order_id
      and (
        o.buyer_id = (select auth.uid())
        or b.user_id = (select auth.uid())
      )
  )
  or (
    assigned_to = (select auth.uid())
    and public.is_support_agent((select auth.uid()))
  )
  or public.is_root_admin((select auth.uid()))
  or public.has_role((select auth.uid()), 'admin'::public.app_role)
  or public.has_admin_permission((select auth.uid()), 'manage_support'::public.admin_permission)
  or public.has_admin_permission((select auth.uid()), 'manage_payments'::public.admin_permission)
);

commit;
