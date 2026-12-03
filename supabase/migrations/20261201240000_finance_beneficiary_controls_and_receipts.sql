begin;

create table if not exists public.p2p_beneficiary_controls (
  beneficiary_id uuid primary key
    references public.p2p_beneficiaries(id) on delete restrict,
  status text not null check (status in ('active', 'suspended', 'banned')),
  reason text not null,
  updated_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now()
);

alter table public.p2p_beneficiary_controls enable row level security;
revoke all on public.p2p_beneficiary_controls from public, anon, authenticated;

create table if not exists public.p2p_beneficiary_control_events (
  id uuid primary key default gen_random_uuid(),
  beneficiary_id uuid not null
    references public.p2p_beneficiaries(id) on delete restrict,
  application_id uuid references public.p2p_beneficiary_applications(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('suspended', 'banned', 'reinstated')),
  reason text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_p2p_beneficiary_control_events_history
  on public.p2p_beneficiary_control_events (beneficiary_id, created_at desc);

alter table public.p2p_beneficiary_control_events enable row level security;
revoke all on public.p2p_beneficiary_control_events from public, anon, authenticated;

create or replace function public.prevent_p2p_beneficiary_control_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  raise exception 'P2P_BENEFICIARY_CONTROL_HISTORY_IS_APPEND_ONLY'
    using errcode = '23514';
end;
$function$;

drop trigger if exists trg_prevent_p2p_beneficiary_control_event_mutation
  on public.p2p_beneficiary_control_events;
create trigger trg_prevent_p2p_beneficiary_control_event_mutation
before update or delete on public.p2p_beneficiary_control_events
for each row execute function public.prevent_p2p_beneficiary_control_event_mutation();
revoke all on function public.prevent_p2p_beneficiary_control_event_mutation()
  from public, anon, authenticated;

create or replace function public.prevent_reactivation_of_banned_p2p_beneficiary()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'active'
     and old.status is distinct from new.status
     and exists (
       select 1
       from public.p2p_beneficiary_controls control
       where control.beneficiary_id = old.id
         and control.status = 'banned'
     ) then
    raise exception 'P2P_BENEFICIARY_BANNED'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_prevent_reactivation_of_banned_p2p_beneficiary
  on public.p2p_beneficiaries;
create trigger trg_prevent_reactivation_of_banned_p2p_beneficiary
before update of status on public.p2p_beneficiaries
for each row execute function public.prevent_reactivation_of_banned_p2p_beneficiary();
revoke all on function public.prevent_reactivation_of_banned_p2p_beneficiary()
  from public, anon, authenticated;

create or replace function public.admin_list_p2p_beneficiaries()
returns table (
  application_id uuid,
  user_id uuid,
  legal_name text,
  phone text,
  application_status text,
  requested_channels text[],
  notes text,
  rejection_reason text,
  application_created_at timestamptz,
  beneficiary_id uuid,
  beneficiary_status text,
  control_status text,
  control_reason text,
  verification_level smallint,
  active_bank_accounts bigint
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
  select application.id,
    coalesce(application.user_id, beneficiary.user_id),
    coalesce(application.legal_name, app_user.full_name, 'Beneficiário sem candidatura'),
    application.phone,
    coalesce(application.status, beneficiary.status),
    coalesce(application.requested_channels, array[]::text[]),
    application.notes,
    application.rejection_reason,
    coalesce(application.created_at, beneficiary.created_at),
    beneficiary.id,
    coalesce(control.status, beneficiary.status, application.status),
    control.status,
    control.reason,
    beneficiary.verification_level::smallint,
    count(account.id) filter (
      where account.active and account.verified_at is not null
    )
  from public.p2p_beneficiary_applications application
  full outer join public.p2p_beneficiaries beneficiary
    on beneficiary.application_id = application.id
  left join public.p2p_beneficiary_controls control
    on control.beneficiary_id = beneficiary.id
  left join public.p2p_beneficiary_accounts account
    on account.beneficiary_id = beneficiary.id
  left join public.users app_user
    on app_user.id = coalesce(application.user_id, beneficiary.user_id)
  group by
    application.id, application.user_id, application.legal_name, application.phone,
    application.status, application.requested_channels, application.notes,
    application.rejection_reason, application.created_at,
    beneficiary.id, beneficiary.user_id, beneficiary.status, beneficiary.created_at,
    beneficiary.verification_level, control.status, control.reason, app_user.full_name
  order by
    case when application.status in ('pending', 'under_review') then 0 else 1 end,
    coalesce(application.created_at, beneficiary.created_at) desc;
end;
$function$;

create or replace function public.admin_set_p2p_beneficiary_control(
  p_beneficiary_id uuid,
  p_action text,
  p_reason text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_beneficiary public.p2p_beneficiaries%rowtype;
  v_status text;
  v_audit_action text;
  v_reason text;
begin
  if auth.uid() is null or not (
    public.is_root_admin(auth.uid())
    or public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) then
    raise exception 'PAYMENT_ADMIN_REQUIRED';
  end if;
  if p_action not in ('suspend', 'ban', 'reinstate') then
    raise exception 'INVALID_BENEFICIARY_CONTROL_ACTION' using errcode = '22023';
  end if;
  v_reason := nullif(btrim(p_reason), '');
  if v_reason is null or length(v_reason) < 4 or length(v_reason) > 500 then
    raise exception 'CONTROL_REASON_REQUIRED' using errcode = '22023';
  end if;

  select * into v_beneficiary
  from public.p2p_beneficiaries
  where id = p_beneficiary_id
  for update;
  if not found then
    raise exception 'P2P_BENEFICIARY_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_beneficiary.user_id = auth.uid() then
    raise exception 'CANNOT_REVIEW_OWN_P2P_BENEFICIARY' using errcode = '42501';
  end if;

  if p_action = 'reinstate' then
    if v_beneficiary.verified_at is null or v_beneficiary.approved_at is null then
      raise exception 'P2P_BENEFICIARY_VERIFICATION_REQUIRED' using errcode = '22023';
    end if;
    v_status := 'active';
    v_audit_action := 'reinstated';
  elsif p_action = 'ban' then
    v_status := 'banned';
    v_audit_action := 'banned';
  else
    v_status := 'suspended';
    v_audit_action := 'suspended';
  end if;

  insert into public.p2p_beneficiary_controls (
    beneficiary_id, status, reason, updated_by, updated_at
  ) values (
    v_beneficiary.id, v_status, v_reason, auth.uid(), now()
  )
  on conflict (beneficiary_id) do update
    set status = excluded.status,
        reason = excluded.reason,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;

  update public.p2p_beneficiaries
  set status = case when v_status = 'active' then 'active' else 'suspended' end,
      availability_status = 'offline',
      updated_at = now()
  where id = v_beneficiary.id;

  if v_beneficiary.application_id is not null then
    update public.p2p_beneficiary_applications
    set status = case when v_status = 'active' then 'approved' else 'suspended' end,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        rejection_reason = null,
        updated_at = now()
    where id = v_beneficiary.application_id;
  end if;

  insert into public.p2p_beneficiary_control_events (
    beneficiary_id, application_id, actor_id, action, reason
  ) values (
    v_beneficiary.id, v_beneficiary.application_id, auth.uid(), v_audit_action, v_reason
  );
  return true;
end;
$function$;

create or replace function public.admin_list_p2p_beneficiary_control_events(
  p_beneficiary_id uuid
)
returns table (
  id uuid,
  actor_id uuid,
  action text,
  reason text,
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
  select event.id, event.actor_id, event.action, event.reason, event.created_at
  from public.p2p_beneficiary_control_events event
  where event.beneficiary_id = p_beneficiary_id
  order by event.created_at desc;
end;
$function$;

create or replace function public.get_confirmed_authorized_payment_receipt(
  p_pre_order_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_intent public.payment_intents%rowtype;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_recipient public.payment_authorized_recipients%rowtype;
  v_receipt_number text;
  v_validation_hash text;
  v_material text;
  v_last_four text;
begin
  if v_uid is null then
    raise exception 'TRANSACTION_RECEIPT_FORBIDDEN' using errcode = '42501';
  end if;

  select intent.* into v_intent
  from public.payment_intents intent
  join public.pre_orders pre_order on pre_order.id = intent.pre_order_id
  join public.authorized_payment_reconciliations reconciliation
    on reconciliation.payment_intent_id = intent.id
  where intent.pre_order_id = p_pre_order_id
    and intent.user_id = v_uid
    and pre_order.user_id = v_uid
    and pre_order.payment_status = 'paid'
    and intent.provider_id = 'agrilink_authorized_recipient'
    and intent.purpose = 'order_payment'
    and intent.status = 'succeeded'
    and reconciliation.buyer_id = v_uid
    and reconciliation.credited_amount = intent.amount
    and reconciliation.currency = intent.currency
  order by reconciliation.reconciled_at desc
  limit 1;
  if not found then
    raise exception 'PAYMENT_NOT_RECONCILED' using errcode = '22023';
  end if;

  select * into v_reconciliation
  from public.authorized_payment_reconciliations reconciliation
  where reconciliation.payment_intent_id = v_intent.id;
  if not found
     or v_reconciliation.buyer_id <> v_uid
     or v_reconciliation.credited_amount <> v_intent.amount
     or v_reconciliation.currency <> v_intent.currency then
    raise exception 'PAYMENT_NOT_RECONCILED' using errcode = '22023';
  end if;

  select * into v_recipient
  from public.payment_authorized_recipients recipient
  where recipient.id = v_reconciliation.recipient_id;
  if not found then
    raise exception 'AUTHORIZED_PAYMENT_RECIPIENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_receipt_number := 'AGR-PAY-' || upper(substr(replace(v_intent.id::text, '-', ''), 1, 12));
  v_last_four := right(regexp_replace(coalesce(v_recipient.account_identifier, ''), '[^0-9]', '', 'g'), 4);
  v_material := concat_ws(
    '|', v_receipt_number, v_intent.id, v_intent.pre_order_id,
    v_reconciliation.id, v_reconciliation.bank_credit_reference,
    v_reconciliation.credited_amount, v_reconciliation.currency,
    v_reconciliation.credited_at, v_reconciliation.reconciled_at
  );
  v_validation_hash := upper(encode(public.digest(v_material, 'sha256'), 'hex'));

  return jsonb_build_object(
    'receipt_number', v_receipt_number,
    'validation_hash', v_validation_hash,
    'generated_at', now(),
    'payment_intent_id', v_intent.id,
    'pre_order_id', v_intent.pre_order_id,
    'amount', v_reconciliation.credited_amount,
    'currency', v_reconciliation.currency,
    'transfer_reference', v_reconciliation.buyer_transfer_reference,
    'bank_credit_reference', v_reconciliation.bank_credit_reference,
    'credited_at', v_reconciliation.credited_at,
    'reconciled_at', v_reconciliation.reconciled_at,
    'recipient', jsonb_build_object(
      'name', v_recipient.display_name,
      'bank_name', v_recipient.bank_name,
      'account_last_four', nullif(v_last_four, '')
    )
  );
end;
$function$;

create or replace function public.get_my_confirmed_authorized_payment_receipt_ids()
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_pre_order_ids uuid[];
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  select coalesce(array_agg(intent.pre_order_id order by intent.created_at desc), array[]::uuid[])
  into v_pre_order_ids
  from public.payment_intents intent
  join public.pre_orders pre_order
    on pre_order.id = intent.pre_order_id and pre_order.user_id = v_uid
  join public.authorized_payment_reconciliations reconciliation
    on reconciliation.payment_intent_id = intent.id
  where intent.user_id = v_uid
    and pre_order.payment_status = 'paid'
    and intent.provider_id = 'agrilink_authorized_recipient'
    and intent.purpose = 'order_payment'
    and intent.status = 'succeeded'
    and reconciliation.buyer_id = v_uid
    and reconciliation.credited_amount = intent.amount
    and reconciliation.currency = intent.currency;
  return v_pre_order_ids;
end;
$function$;

revoke all on function public.admin_list_p2p_beneficiaries() from public, anon;
revoke all on function public.admin_set_p2p_beneficiary_control(uuid, text, text) from public, anon;
revoke all on function public.admin_list_p2p_beneficiary_control_events(uuid) from public, anon;
revoke all on function public.get_confirmed_authorized_payment_receipt(uuid) from public, anon;
revoke all on function public.get_my_confirmed_authorized_payment_receipt_ids() from public, anon;

grant execute on function public.admin_list_p2p_beneficiaries() to authenticated;
grant execute on function public.admin_set_p2p_beneficiary_control(uuid, text, text) to authenticated;
grant execute on function public.admin_list_p2p_beneficiary_control_events(uuid) to authenticated;
grant execute on function public.get_confirmed_authorized_payment_receipt(uuid) to authenticated;
grant execute on function public.get_my_confirmed_authorized_payment_receipt_ids() to authenticated;

commit;
