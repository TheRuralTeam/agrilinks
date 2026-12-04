-- Administrative soft-removal for P2P beneficiary bank accounts.
-- Financial history remains immutable; active orders retain their account snapshot/reference.

begin;

alter table public.p2p_beneficiary_accounts
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id),
  add column if not exists archive_reason text;

create index if not exists idx_p2p_beneficiary_accounts_live_admin
  on public.p2p_beneficiary_accounts (beneficiary_id, created_at desc)
  where archived_at is null;

create or replace function public.admin_list_p2p_beneficiary_accounts()
returns table (
  account_id uuid,
  beneficiary_id uuid,
  user_id uuid,
  legal_name text,
  channel text,
  account_identifier text,
  account_holder text,
  currency text,
  max_amount numeric,
  active boolean,
  verified_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not (
    public.is_root_admin(auth.uid())
    or public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) then
    raise exception 'PAYMENT_ADMIN_REQUIRED';
  end if;

  return query
  select account.id, account.beneficiary_id, beneficiary.user_id,
    coalesce(application.legal_name, account.account_holder),
    account.channel, account.account_identifier, account.account_holder,
    account.currency, account.max_amount, account.active, account.verified_at,
    account.archived_at, account.created_at
  from public.p2p_beneficiary_accounts account
  join public.p2p_beneficiaries beneficiary on beneficiary.id = account.beneficiary_id
  left join public.p2p_beneficiary_applications application on application.id = beneficiary.application_id
  order by account.created_at desc;
end;
$function$;

create or replace function public.admin_archive_p2p_beneficiary_account(
  p_account_id uuid,
  p_reason text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_account public.p2p_beneficiary_accounts%rowtype;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if auth.uid() is null or not (
    public.is_root_admin(auth.uid())
    or public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) then
    raise exception 'PAYMENT_ADMIN_REQUIRED';
  end if;
  if v_reason is null or length(v_reason) < 4 or length(v_reason) > 500 then
    raise exception 'P2P_ACCOUNT_ARCHIVE_REASON_REQUIRED' using errcode = '22023';
  end if;

  select * into v_account
  from public.p2p_beneficiary_accounts
  where id = p_account_id
  for update;

  if not found then
    raise exception 'P2P_BENEFICIARY_ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_account.archived_at is not null then
    return true;
  end if;

  if exists (
    select 1
    from public.p2p_orders order_row
    where order_row.beneficiary_account_id = v_account.id
      and order_row.status in (
        'offered', 'accepted', 'payment_pending', 'payment_submitted',
        'payment_detected', 'under_review', 'disputed'
      )
  ) then
    raise exception 'P2P_ACCOUNT_HAS_OPEN_ORDERS' using errcode = '23503';
  end if;

  update public.p2p_beneficiary_accounts
  set active = false,
      verified_at = null,
      verified_by = null,
      archived_at = now(),
      archived_by = auth.uid(),
      archive_reason = v_reason,
      updated_at = now()
  where id = v_account.id;

  insert into public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  values (
    v_account.beneficiary_id,
    auth.uid(),
    'admin.beneficiary_account.archived',
    jsonb_build_object(
      'account_id', v_account.id,
      'channel', v_account.channel,
      'reason', v_reason,
      'was_active', v_account.active,
      'was_verified', v_account.verified_at is not null
    )
  );

  return true;
end;
$function$;

revoke all on function public.admin_list_p2p_beneficiary_accounts() from public, anon, authenticated;
revoke all on function public.admin_archive_p2p_beneficiary_account(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_list_p2p_beneficiary_accounts() to authenticated;
grant execute on function public.admin_archive_p2p_beneficiary_account(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
