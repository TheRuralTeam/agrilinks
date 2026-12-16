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
    join public.p2p_orders o on o.id = d.p2p_order_id
    left join public.p2p_beneficiaries b on b.id = o.beneficiary_id
    where d.id = p2p_dispute_evidence.dispute_id
      and (
        o.buyer_id = (select auth.uid())
        or b.user_id = (select auth.uid())
        or d.assigned_to = (select auth.uid())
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
    join public.p2p_orders o on o.id = e.p2p_order_id
    left join public.p2p_beneficiaries b on b.id = o.beneficiary_id
    where e.object_path = storage.objects.name
      and (
        o.buyer_id = (select auth.uid())
        or b.user_id = (select auth.uid())
        or d.assigned_to = (select auth.uid())
        or public.is_root_admin((select auth.uid()))
        or public.has_role((select auth.uid()), 'admin'::public.app_role)
        or public.has_admin_permission((select auth.uid()), 'manage_support'::public.admin_permission)
        or public.has_admin_permission((select auth.uid()), 'manage_payments'::public.admin_permission)
      )
  )
);

create or replace function public.get_p2p_support_case_queue_v2()
returns table (
  dispute_id uuid,
  p2p_order_id uuid,
  dispute_status text,
  reason text,
  opened_by uuid,
  assigned_to uuid,
  assigned_at timestamptz,
  assignment_note text,
  created_at timestamptz,
  updated_at timestamptz,
  amount numeric,
  currency text,
  payment_channel text,
  order_status text,
  buyer_id uuid,
  beneficiary_id uuid,
  bank_reconciled_at timestamptz,
  bank_credit_reference text,
  bank_evidence_reference text,
  bank_credited_amount numeric,
  bank_credited_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_can_manage boolean;
begin
  if v_user is null then raise exception 'AUTH_REQUIRED'; end if;
  v_can_manage := public.is_root_admin(v_user)
    or public.has_role(v_user, 'admin'::public.app_role)
    or public.has_admin_permission(v_user, 'manage_support'::public.admin_permission)
    or public.has_admin_permission(v_user, 'manage_payments'::public.admin_permission);
  if not v_can_manage and not public.is_support_agent(v_user) then
    raise exception 'SUPPORT_ACCESS_REQUIRED';
  end if;

  return query
  select
    d.id,
    o.id,
    d.status,
    d.reason,
    d.opened_by,
    d.assigned_to,
    d.assigned_at,
    d.assignment_note,
    d.created_at,
    d.updated_at,
    o.amount,
    o.currency::text,
    o.payment_channel,
    o.status,
    o.buyer_id,
    o.beneficiary_id,
    o.bank_reconciled_at,
    o.bank_credit_reference,
    o.bank_evidence_reference,
    o.bank_credited_amount,
    o.bank_credited_at
  from public.p2p_disputes d
  join public.p2p_orders o on o.id = d.p2p_order_id
  where d.status in ('open', 'under_review')
    and (
      v_can_manage
      or d.assigned_to = v_user
      or d.assigned_to is null
    )
  order by
    case when d.assigned_to = v_user then 0 when d.assigned_to is null then 1 else 2 end,
    d.created_at asc;
end;
$function$;

revoke all on function public.get_p2p_support_case_queue_v2() from public, anon;
grant execute on function public.get_p2p_support_case_queue_v2() to authenticated;

commit;
