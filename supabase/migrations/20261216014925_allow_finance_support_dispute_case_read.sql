begin;

drop policy if exists "P2P disputes view support and finance reviewers" on public.p2p_disputes;
create policy "P2P disputes view support and finance reviewers"
on public.p2p_disputes
for select
to authenticated
using (
  public.is_root_admin((select auth.uid()))
  or public.has_role((select auth.uid()), 'admin'::public.app_role)
  or public.has_admin_permission((select auth.uid()), 'manage_support'::public.admin_permission)
  or public.has_admin_permission((select auth.uid()), 'manage_payments'::public.admin_permission)
);

commit;
