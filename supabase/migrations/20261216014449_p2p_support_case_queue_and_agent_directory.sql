begin;

create or replace function public.get_p2p_support_case_queue()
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
  beneficiary_id uuid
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
    or public.has_admin_permission(v_user, 'manage_support'::public.admin_permission);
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
    o.beneficiary_id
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

create or replace function public.admin_list_p2p_support_agents()
returns table (agent_id uuid, full_name text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not (
    public.is_root_admin(v_user)
    or public.has_admin_permission(v_user, 'manage_support'::public.admin_permission)
  ) then
    raise exception 'MANAGE_SUPPORT_PERMISSION_REQUIRED';
  end if;

  return query
  select u.id, coalesce(nullif(btrim(u.full_name), ''), 'Agente de suporte')
  from public.user_roles ur
  join public.users u on u.id = ur.user_id
  where ur.role = 'support_agent'
  order by coalesce(nullif(btrim(u.full_name), ''), 'Agente de suporte');
end;
$function$;

revoke all on function public.get_p2p_support_case_queue() from public, anon;
grant execute on function public.get_p2p_support_case_queue() to authenticated;
revoke all on function public.admin_list_p2p_support_agents() from public, anon;
grant execute on function public.admin_list_p2p_support_agents() to authenticated;

commit;
