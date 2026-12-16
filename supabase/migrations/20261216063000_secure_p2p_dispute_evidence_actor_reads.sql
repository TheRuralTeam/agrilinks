begin;

drop policy if exists "P2P dispute evidence visible to participants and assigned support" on public.p2p_dispute_evidence;
create policy "P2P dispute evidence visible to participants and assigned support"
on public.p2p_dispute_evidence
for select
to authenticated
using (
  exists (
    select 1
    from public.p2p_disputes d
    where d.id = p2p_dispute_evidence.dispute_id
      and (
        public.p2p_actor_can_view_order(d.p2p_order_id, (select auth.uid()))
        or (
          d.assigned_to = (select auth.uid())
          and public.is_support_agent((select auth.uid()))
        )
        or public.is_root_admin((select auth.uid()))
        or public.has_role((select auth.uid()), 'admin'::public.app_role)
        or public.has_admin_permission((select auth.uid()), 'manage_support'::public.admin_permission)
        or public.has_admin_permission((select auth.uid()), 'manage_payments'::public.admin_permission)
      )
  )
);

drop policy if exists "P2P dispute evidence readable by authorized case actors" on storage.objects;
create policy "P2P dispute evidence readable by authorized case actors"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'p2p-dispute-evidence'
  and exists (
    select 1
    from public.p2p_dispute_evidence e
    join public.p2p_disputes d on d.id = e.dispute_id
    where e.object_path = storage.objects.name
      and (
        public.p2p_actor_can_view_order(d.p2p_order_id, (select auth.uid()))
        or (
          d.assigned_to = (select auth.uid())
          and public.is_support_agent((select auth.uid()))
        )
        or public.is_root_admin((select auth.uid()))
        or public.has_role((select auth.uid()), 'admin'::public.app_role)
        or public.has_admin_permission((select auth.uid()), 'manage_support'::public.admin_permission)
        or public.has_admin_permission((select auth.uid()), 'manage_payments'::public.admin_permission)
      )
  )
);

commit;
