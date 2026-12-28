-- Let finance managers with manage_payments permission read payout and beneficiary
-- metadata needed by the administrative Unitel payout queue and audit trace.
drop policy if exists "Payout participants can read their payout status" on public.marketplace_payouts;
create policy "Payout participants can read their payout status"
on public.marketplace_payouts for select to authenticated
using (
 recipient_user_id=(select auth.uid())
 or public.is_root_admin((select auth.uid()))
 or public.has_role((select auth.uid()),'admin'::public.app_role)
 or public.has_admin_permission((select auth.uid()),'manage_payments'::public.admin_permission)
);

drop policy if exists "Recipients and admins can read payout beneficiary status" on public.marketplace_payout_beneficiaries;
create policy "Recipients and admins can read payout beneficiary status"
on public.marketplace_payout_beneficiaries for select to authenticated
using (
 user_id=(select auth.uid())
 or public.is_root_admin((select auth.uid()))
 or public.has_role((select auth.uid()),'admin'::public.app_role)
 or public.has_admin_permission((select auth.uid()),'manage_payments'::public.admin_permission)
);

drop policy if exists "Admins can read payout audit" on public.marketplace_payout_audit;
create policy "Admins can read payout audit"
on public.marketplace_payout_audit for select to authenticated
using (
 public.is_root_admin((select auth.uid()))
 or public.has_role((select auth.uid()),'admin'::public.app_role)
 or public.has_admin_permission((select auth.uid()),'manage_payments'::public.admin_permission)
);
