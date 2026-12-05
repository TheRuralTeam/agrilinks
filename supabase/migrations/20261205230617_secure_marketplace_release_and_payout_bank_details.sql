-- Forward-only production correction.
-- The production ledger does not contain the historical migration that introduced
-- the explicit release RPC, so this migration installs only the required forward state.
-- Release rechecks the complete bank-credit record and each allocation split against
-- the immutable snapshot; beneficiary disablement is guarded against active transfers.
begin;

-- Reconciliation rows may only be inserted by the permission-checked SECURITY DEFINER
-- RPC. service_role bypasses RLS, so remove its direct table privileges as well.
-- The RPC owner retains the rights required to write the append-only record.
revoke all on table public.authorized_payment_reconciliations
  from public, anon, authenticated, service_role;

-- A buyer receipt is a logistics event only. Remove all legacy cross-domain triggers.
drop trigger if exists trg_release_marketplace_allocations_after_buyer_receipt on public.freight_loads;
drop trigger if exists trg_complete_pre_order_after_buyer_receipt on public.freight_loads;
drop trigger if exists sync_pre_order_after_freight_load_status on public.freight_loads;

-- Remove the now-unreferenced trigger functions so the legacy paths cannot be
-- reattached accidentally by later migrations.
drop function if exists public.release_marketplace_allocations_after_buyer_receipt();
drop function if exists public.complete_pre_order_after_buyer_receipt();
drop function if exists public.sync_pre_order_with_freight_load();

-- Reinstall the explicit four-eyes financial release command from the reviewed
-- financial P0 implementation, against the already-present production schema.
create or replace function public.admin_release_marketplace_allocations_after_delivery(
  p_freight_load_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_load public.freight_loads%rowtype;
  v_intent public.payment_intents%rowtype;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_reviewer_id uuid;
  v_allocation_count integer;
  v_blocked_count integer;
  v_available_count integer;
  v_total numeric(15,2);
  v_released integer;
  v_supplier_count integer;
  v_driver_count integer;
  v_fee_count integer;
  v_supplier_amount numeric(15,2);
  v_driver_allocation_amount numeric(15,2);
  v_platform_fee_amount numeric(15,2);
  v_allocation_mismatch_count integer;
begin
  perform public.assert_payment_admin();

  if p_freight_load_id is null then
    raise exception 'FREIGHT_LOAD_REQUIRED' using errcode = '22023';
  end if;

  select * into v_load
  from public.freight_loads
  where id = p_freight_load_id
  for update;
  if not found then
    raise exception 'FREIGHT_LOAD_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_load.status <> 'delivered'
     or v_load.pre_order_id is null
     or v_load.driver_id is null
     or v_load.buyer_id is null
     or v_load.supplier_id is null
     or v_load.supplier_handover_confirmed_at is null
     or v_load.driver_pickup_confirmed_at is null
     or v_load.driver_delivery_confirmed_at is null
     or v_load.buyer_receipt_confirmed_at is null
     or not exists (
       select 1 from public.freight_delivery_evidence de
       where de.freight_load_id = v_load.id
         and de.driver_id = v_load.driver_id
     ) then
    raise exception 'EVIDENCE_BACKED_BUYER_RECEIPT_REQUIRED' using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.pre_orders po
    where po.id = v_load.pre_order_id
      and po.user_id = v_load.buyer_id
      and po.payment_status = 'paid'
      and po.status in ('accepted','completed')
  ) then
    raise exception 'PAID_LINKED_PRE_ORDER_REQUIRED' using errcode = '23514';
  end if;

  select pi.* into v_intent
  from public.payment_intents pi
  join public.authorized_payment_reconciliations r
    on r.payment_intent_id = pi.id
  where pi.pre_order_id = v_load.pre_order_id
    and pi.user_id = v_load.buyer_id
    and pi.provider_id = 'agrilink_authorized_recipient'
    and pi.provider_reference is not null
    and pi.purpose = 'order_payment'
    and pi.status = 'succeeded'
    and pi.financial_snapshot is not null
    and pi.financial_snapshot->>'freight_load_id' = v_load.id::text
  order by pi.completed_at desc nulls last, pi.created_at desc
  limit 1
  for update of pi;

  if not found then
    raise exception 'INDEPENDENT_BANK_CREDIT_RECONCILIATION_REQUIRED' using errcode = '23514';
  end if;

  select * into v_reconciliation
  from public.authorized_payment_reconciliations
  where payment_intent_id = v_intent.id
  for share;

  if not found
     or v_reconciliation.buyer_id is distinct from v_intent.user_id
     or round(v_reconciliation.credited_amount, 2) is distinct from round(v_intent.amount, 2)
     or v_reconciliation.currency::text is distinct from v_intent.currency::text
     or v_reconciliation.recipient_id::text is distinct from v_intent.financial_snapshot->>'recipient_id'
     or v_reconciliation.buyer_transfer_reference is distinct from v_intent.provider_reference
     or nullif(btrim(v_reconciliation.bank_credit_reference), '') is null
     or v_reconciliation.credited_at is null
     or v_reconciliation.credited_at > now()
     or nullif(btrim(v_reconciliation.evidence_reference), '') is null then
    raise exception 'BANK_CREDIT_RECONCILIATION_DOES_NOT_MATCH_PAYMENT' using errcode = '23514';
  end if;

  v_reviewer_id := v_reconciliation.reviewer_id;

  if v_reviewer_id is null or v_reviewer_id = auth.uid() then
    raise exception 'SEPARATION_OF_DUTIES_REQUIRED_FOR_RELEASE' using errcode = '42501';
  end if;

  if (v_intent.financial_snapshot->>'supplier_id')::uuid is distinct from v_load.supplier_id
     or (v_intent.financial_snapshot->>'driver_id')::uuid is distinct from v_load.driver_id
     or round(v_intent.amount, 2) is distinct from round(
       (v_intent.financial_snapshot->>'product_gross')::numeric
       + (v_intent.financial_snapshot->>'freight_gross')::numeric, 2
     )
     or v_intent.currency::text is distinct from 'AOA' then
    raise exception 'FINANCIAL_SNAPSHOT_DOES_NOT_MATCH_DELIVERY' using errcode = '23514';
  end if;

  select count(*),
         round(coalesce(sum(pa.amount), 0), 2),
         count(*) filter (where pa.status = 'blocked'),
         count(*) filter (where pa.status = 'available'),
         count(*) filter (
           where pa.allocation_type = 'seller'
             and pa.recipient_user_id = (v_intent.financial_snapshot->>'supplier_id')::uuid
         ),
         count(*) filter (
           where pa.allocation_type = 'driver'
             and pa.recipient_user_id = (v_intent.financial_snapshot->>'driver_id')::uuid
         ),
         count(*) filter (where pa.allocation_type = 'platform_fee'),
         round(coalesce(sum(pa.amount) filter (where pa.allocation_type = 'seller'), 0), 2),
         round(coalesce(sum(pa.amount) filter (where pa.allocation_type = 'driver'), 0), 2),
         round(coalesce(sum(pa.amount) filter (where pa.allocation_type = 'platform_fee'), 0), 2),
         count(*) filter (
           where pa.currency::text is distinct from v_intent.currency::text
              or pa.order_id is distinct from v_load.order_id
         )
  into v_allocation_count, v_total, v_blocked_count, v_available_count,
       v_supplier_count, v_driver_count, v_fee_count,
       v_supplier_amount, v_driver_allocation_amount, v_platform_fee_amount,
       v_allocation_mismatch_count
  from public.payment_allocations pa
  where pa.payment_intent_id = v_intent.id
    and pa.metadata->>'freight_load_id' = v_load.id::text;

  if v_allocation_count <> 3
     or v_total <> round(v_intent.amount, 2)
     or v_supplier_count <> 1
     or v_driver_count <> 1
     or v_fee_count <> 1
     or v_supplier_amount <> round((v_intent.financial_snapshot->>'supplier_net_amount')::numeric, 2)
     or v_driver_allocation_amount <> round((v_intent.financial_snapshot->>'driver_net_amount')::numeric, 2)
     or v_platform_fee_amount <> round(
       (v_intent.financial_snapshot->>'supplier_commission_amount')::numeric
       + (v_intent.financial_snapshot->>'freight_commission_amount')::numeric, 2
     )
     or v_allocation_mismatch_count <> 0 then
    raise exception 'RECONCILED_ALLOCATION_SET_INVALID' using errcode = '23514';
  end if;

  -- Idempotent retry after a successful release.
  if v_blocked_count = 0 and v_available_count = 3 then
    return 0;
  end if;

  if v_blocked_count <> 3 or v_available_count <> 0 then
    raise exception 'PARTIAL_ALLOCATION_RELEASE_REQUIRES_REVIEW' using errcode = '23514';
  end if;

  update public.payment_allocations pa
  set status = 'available',
      released_at = coalesce(pa.released_at, now()),
      metadata = pa.metadata || jsonb_build_object(
        'released_by_gate', 'admin_release_after_reconciled_delivery',
        'released_by', auth.uid(),
        'released_at', now(),
        'bank_reconciliation_required', true
      )
  where pa.payment_intent_id = v_intent.id
    and pa.metadata->>'freight_load_id' = v_load.id::text
    and pa.status = 'blocked';

  get diagnostics v_released = row_count;
  if v_released <> 3 then
    raise exception 'ALLOCATION_RELEASE_COUNT_MISMATCH' using errcode = '23514';
  end if;

  perform public.create_freight_settlement_if_ready(v_load.id);

  insert into public.marketplace_payout_audit(payout_id, actor_id, action, metadata)
  select mp.id, auth.uid(), 'payout.released_to_manual_queue',
         jsonb_build_object(
           'freight_load_id', v_load.id,
           'payment_intent_id', v_intent.id,
           'payment_allocation_id', mp.payment_allocation_id,
           'released_at', now(),
           'bank_reconciliation_reviewer_id', v_reviewer_id
         )
  from public.marketplace_payouts mp
  join public.payment_allocations pa on pa.id = mp.payment_allocation_id
  where pa.payment_intent_id = v_intent.id
    and pa.allocation_type in ('seller','driver');

  insert into public.audit_logs(user_id, action, event_type, details)
  values (
    auth.uid(),
    'marketplace.allocations.released',
    'BANK_RECONCILIATION_AND_DELIVERY_GATES_PASSED',
    jsonb_build_object(
      'freight_load_id', v_load.id,
      'pre_order_id', v_load.pre_order_id,
      'payment_intent_id', v_intent.id,
      'released_allocation_count', v_released,
      'bank_reconciliation_reviewer_id', v_reviewer_id
    )
  );

  return v_released;
end;
$function$;

revoke all on function public.admin_release_marketplace_allocations_after_delivery(uuid) from public, anon;
grant execute on function public.admin_release_marketplace_allocations_after_delivery(uuid) to authenticated;

comment on function public.admin_release_marketplace_allocations_after_delivery(uuid) is
  'Admin-only, four-eyes release: requires independent bank-credit reconciliation plus evidence-backed buyer receipt; idempotent and append-audited.';

-- Private payout destination storage. Raw account coordinates never enter the
-- exposed public schema or the public profile directory.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

create table if not exists private.marketplace_payout_beneficiary_details (
  beneficiary_id uuid primary key
    references public.marketplace_payout_beneficiaries(id) on delete restrict,
  bank_name text not null check (char_length(btrim(bank_name)) between 2 and 100),
  account_identifier_type text not null
    check (account_identifier_type in ('iban','nib','account_number')),
  account_identifier text not null,
  bic_swift text,
  bank_branch text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payout_bank_identifier_nonempty check (char_length(btrim(account_identifier)) between 5 and 34),
  constraint payout_bic_swift_format check (
    bic_swift is null or upper(btrim(bic_swift)) ~ '^[A-Z0-9]{8}([A-Z0-9]{3})?$'
  )
);

alter table private.marketplace_payout_beneficiary_details enable row level security;
revoke all on private.marketplace_payout_beneficiary_details from public, anon, authenticated, service_role;

create or replace function private.is_valid_iban(p_iban text)
returns boolean
language plpgsql
immutable
strict
set search_path = ''
as $iban$
declare
  v_iban text := upper(regexp_replace(btrim(p_iban), '[[:space:]]', '', 'g'));
  v_remainder integer := 0;
  v_char text;
  v_value integer;
  i integer;
begin
  if length(v_iban) < 15 or length(v_iban) > 34
     or v_iban !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]+$' then
    return false;
  end if;

  v_iban := substr(v_iban, 5) || substr(v_iban, 1, 4);
  for i in 1..length(v_iban) loop
    v_char := substr(v_iban, i, 1);
    if v_char ~ '^[0-9]$' then
      v_remainder := (v_remainder * 10 + v_char::integer) % 97;
    else
      v_value := ascii(v_char) - 55;
      v_remainder := (v_remainder * 10 + (v_value / 10)) % 97;
      v_remainder := (v_remainder * 10 + (v_value % 10)) % 97;
    end if;
  end loop;
  return v_remainder = 1;
end;
$iban$;

revoke all on function private.is_valid_iban(text) from public, anon, authenticated, service_role;

create or replace function public.submit_my_marketplace_payout_bank_details(
  p_bank_name text,
  p_account_holder text,
  p_account_identifier_type text,
  p_account_identifier text,
  p_bic_swift text default null,
  p_bank_branch text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $submit$
declare
  v_actor_id uuid := auth.uid();
  v_user public.users%rowtype;
  v_beneficiary_id uuid;
  v_identifier text;
  v_masked text;
  v_reference text;
begin
  if v_actor_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into v_user
  from public.users
  where id = v_actor_id
  for update;
  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_user.user_type is null or v_user.user_type::text not in ('agricultor','motorista') then
    raise exception 'PAYOUT_BANK_DETAILS_ONLY_FOR_SUPPLIERS_AND_DRIVERS' using errcode = '42501';
  end if;

  if nullif(btrim(p_bank_name), '') is null
     or char_length(btrim(p_bank_name)) > 100
     or nullif(btrim(p_account_holder), '') is null
     or char_length(btrim(p_account_holder)) not between 2 and 160
     or p_account_identifier_type is null
     or p_account_identifier_type not in ('iban','nib','account_number')
     or nullif(btrim(p_account_identifier), '') is null
     or (p_bic_swift is not null and upper(btrim(p_bic_swift)) !~ '^[A-Z0-9]{8}([A-Z0-9]{3})?$') then
    raise exception 'INVALID_PAYOUT_BANK_DETAILS' using errcode = '22023';
  end if;

  v_identifier := upper(regexp_replace(btrim(p_account_identifier), '[[:space:]-]', '', 'g'));
  if p_account_identifier_type = 'iban' and not private.is_valid_iban(v_identifier) then
    raise exception 'INVALID_IBAN_CHECKSUM_OR_FORMAT' using errcode = '22023';
  elsif p_account_identifier_type = 'nib' and v_identifier !~ '^[0-9]{21}$' then
    raise exception 'INVALID_ANGOLA_NIB_FORMAT' using errcode = '22023';
  elsif p_account_identifier_type = 'account_number' and v_identifier !~ '^[A-Z0-9]{5,34}$' then
    raise exception 'INVALID_BANK_ACCOUNT_NUMBER_FORMAT' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.marketplace_payout_beneficiaries b
    where b.user_id = v_actor_id and b.status = 'verified'
  ) then
    raise exception 'EXISTING_VERIFIED_OR_DISABLED_PAYOUT_DESTINATION_REQUIRES_ADMIN_REVIEW'
      using errcode = '23514';
  end if;

  select b.id into v_beneficiary_id
  from public.marketplace_payout_beneficiaries b
  where b.user_id = v_actor_id
    and b.channel = 'bank_transfer'
    and b.status in ('pending','rejected')
  order by b.created_at desc
  limit 1
  for update;

  v_masked := case p_account_identifier_type
    when 'iban' then 'IBAN •••• ' || right(v_identifier, 4)
    when 'nib' then 'NIB •••• ' || right(v_identifier, 4)
    else 'Conta •••• ' || right(v_identifier, 4)
  end;
  v_reference := 'manual-bank:' || gen_random_uuid()::text;

  if v_beneficiary_id is null then
    insert into public.marketplace_payout_beneficiaries(
      user_id, channel, provider_beneficiary_ref, account_holder,
      masked_account_label, currency, status
    )
    values (
      v_actor_id, 'bank_transfer', v_reference, btrim(p_account_holder),
      v_masked, 'AOA', 'pending'
    )
    returning id into v_beneficiary_id;
  else
    update public.marketplace_payout_beneficiaries
    set provider_beneficiary_ref = v_reference,
        account_holder = btrim(p_account_holder),
        masked_account_label = v_masked,
        status = 'pending',
        verified_at = null,
        verified_by = null,
        rejection_reason = null,
        updated_at = now()
    where id = v_beneficiary_id;
  end if;

  insert into private.marketplace_payout_beneficiary_details(
    beneficiary_id, bank_name, account_identifier_type, account_identifier,
    bic_swift, bank_branch, updated_at
  )
  values (
    v_beneficiary_id, btrim(p_bank_name), p_account_identifier_type, v_identifier,
    nullif(upper(btrim(p_bic_swift)), ''), nullif(btrim(p_bank_branch), ''), now()
  )
  on conflict (beneficiary_id) do update
    set bank_name = excluded.bank_name,
        account_identifier_type = excluded.account_identifier_type,
        account_identifier = excluded.account_identifier,
        bic_swift = excluded.bic_swift,
        bank_branch = excluded.bank_branch,
        updated_at = now();

  insert into public.marketplace_payout_audit(beneficiary_id, actor_id, action, metadata)
  values (
    v_beneficiary_id, v_actor_id, 'beneficiary.submitted_by_owner',
    jsonb_build_object(
      'channel', 'bank_transfer',
      'account_identifier_type', p_account_identifier_type,
      'bank_name', btrim(p_bank_name),
      'masked_account_label', v_masked
    )
  );

  return v_beneficiary_id;
end;
$submit$;

revoke all on function public.submit_my_marketplace_payout_bank_details(text,text,text,text,text,text) from public, anon;
grant execute on function public.submit_my_marketplace_payout_bank_details(text,text,text,text,text,text) to authenticated;

create or replace function public.get_my_marketplace_payout_beneficiary_status()
returns table (
  id uuid,
  account_holder text,
  masked_account_label text,
  status text,
  rejection_reason text,
  verified_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
stable
set search_path = ''
as $my_status$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  return query
  select b.id, b.account_holder, b.masked_account_label, b.status,
         b.rejection_reason, b.verified_at, b.created_at
  from public.marketplace_payout_beneficiaries b
  where b.user_id = v_user_id and b.channel = 'bank_transfer'
  order by b.created_at desc
  limit 1;
end;
$my_status$;

revoke all on function public.get_my_marketplace_payout_beneficiary_status() from public, anon;
grant execute on function public.get_my_marketplace_payout_beneficiary_status() to authenticated;

create or replace function public.admin_list_marketplace_payout_beneficiaries(
  p_status text default 'pending'
)
returns table (
  beneficiary_id uuid,
  user_id uuid,
  full_name text,
  user_type text,
  profile_verified boolean,
  account_holder text,
  bank_name text,
  account_identifier_type text,
  account_identifier text,
  bic_swift text,
  bank_branch text,
  masked_account_label text,
  status text,
  rejection_reason text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $admin_list$
begin
  perform public.assert_payment_admin();
  if p_status is not null and p_status not in ('pending','verified','rejected','disabled','all') then
    raise exception 'INVALID_PAYOUT_BENEFICIARY_FILTER' using errcode = '22023';
  end if;

  return query
  select b.id, b.user_id, u.full_name, u.user_type::text, u.verified,
         b.account_holder, d.bank_name, d.account_identifier_type,
         d.account_identifier, d.bic_swift, d.bank_branch,
         b.masked_account_label, b.status, b.rejection_reason, b.created_at
  from public.marketplace_payout_beneficiaries b
  join public.users u on u.id = b.user_id
  join private.marketplace_payout_beneficiary_details d on d.beneficiary_id = b.id
  where p_status is null or p_status = 'all' or b.status = p_status
  order by case b.status when 'pending' then 0 else 1 end, b.created_at desc;
end;
$admin_list$;

revoke all on function public.admin_list_marketplace_payout_beneficiaries(text) from public, anon;
grant execute on function public.admin_list_marketplace_payout_beneficiaries(text) to authenticated;

create or replace function public.admin_review_marketplace_payout_beneficiary(
  p_beneficiary_id uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $payout_review$
declare
  v_beneficiary public.marketplace_payout_beneficiaries%rowtype;
  v_user_id uuid;
begin
  perform public.assert_payment_admin();
  if p_decision is null or p_decision not in ('verified','rejected','disabled') then
    raise exception 'INVALID_BENEFICIARY_DECISION' using errcode = '22023';
  end if;
  if p_decision in ('rejected','disabled') and nullif(btrim(p_reason), '') is null then
    raise exception 'BENEFICIARY_REVIEW_REASON_REQUIRED' using errcode = '22023';
  end if;

  select user_id into v_user_id
  from public.marketplace_payout_beneficiaries
  where id = p_beneficiary_id;
  if not found then
    raise exception 'PAYOUT_BENEFICIARY_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- Match the owner-submission lock order (user row, then beneficiary row) so
  -- concurrent edits and admin verification cannot create a stale pending row.
  perform 1 from public.users where id = v_user_id for update;

  select * into v_beneficiary
  from public.marketplace_payout_beneficiaries
  where id = p_beneficiary_id
  for update;
  if not found then
    raise exception 'PAYOUT_BENEFICIARY_NOT_FOUND' using errcode = 'P0002';
  end if;

  if p_decision = 'verified' and v_beneficiary.status not in ('pending','rejected') then
    raise exception 'ONLY_PENDING_OR_REJECTED_BENEFICIARIES_CAN_BE_VERIFIED' using errcode = '23514';
  end if;
  if p_decision = 'rejected' and v_beneficiary.status <> 'pending' then
    raise exception 'ONLY_PENDING_BENEFICIARIES_CAN_BE_REJECTED' using errcode = '23514';
  end if;
  if p_decision = 'disabled' and v_beneficiary.status <> 'verified' then
    raise exception 'ONLY_VERIFIED_BENEFICIARIES_CAN_BE_DISABLED' using errcode = '23514';
  end if;
  if p_decision = 'disabled' and exists (
    select 1 from public.marketplace_payouts p
    where p.beneficiary_id = v_beneficiary.id
      and p.status = 'processing'
  ) then
    raise exception 'PROCESSING_PAYOUT_MUST_BE_RESOLVED_BEFORE_DISABLING_BENEFICIARY' using errcode = '23514';
  end if;

  if p_decision = 'verified' and not exists (
    select 1 from public.users u
    where u.id = v_beneficiary.user_id and u.verified is true
  ) then
    raise exception 'PROFILE_VERIFICATION_REQUIRED_BEFORE_PAYOUT_BENEFICIARY' using errcode = '23514';
  end if;

  if p_decision = 'verified'
     and v_beneficiary.provider_beneficiary_ref like 'manual-bank:%'
     and not exists (
       select 1 from private.marketplace_payout_beneficiary_details d
       where d.beneficiary_id = v_beneficiary.id
     ) then
    raise exception 'PRIVATE_BANK_DETAILS_REQUIRED_BEFORE_VERIFICATION' using errcode = '23514';
  end if;

  if p_decision = 'verified' and exists (
    select 1 from public.marketplace_payout_beneficiaries b
    where b.user_id = v_beneficiary.user_id
      and b.status = 'verified'
      and b.id <> v_beneficiary.id
  ) then
    raise exception 'USER_ALREADY_HAS_VERIFIED_PAYOUT_BENEFICIARY' using errcode = '23505';
  end if;

  update public.marketplace_payout_beneficiaries
  set status = p_decision,
      verified_at = case when p_decision = 'verified' then now() else null end,
      verified_by = case when p_decision = 'verified' then auth.uid() else null end,
      rejection_reason = case when p_decision = 'rejected' then nullif(btrim(p_reason), '') else null end,
      updated_at = now()
  where id = p_beneficiary_id;

  if p_decision = 'verified' then
    update public.marketplace_payouts p
    set beneficiary_id = v_beneficiary.id,
        status = 'awaiting_manual_payout',
        updated_at = now()
    where p.recipient_user_id = v_beneficiary.user_id
      and p.status = 'awaiting_beneficiary_verification';

    update public.marketplace_payouts p
    set status = 'awaiting_manual_payout',
        updated_at = now()
    where p.beneficiary_id = p_beneficiary_id
      and p.status = 'blocked';
  elsif p_decision in ('rejected','disabled') then
    update public.marketplace_payouts p
    set status = 'blocked',
        updated_at = now()
    where p.beneficiary_id = p_beneficiary_id
      and p.status in ('awaiting_manual_payout','failed');
  end if;

  insert into public.marketplace_payout_audit(beneficiary_id, actor_id, action, metadata)
  values (
    p_beneficiary_id, auth.uid(), 'beneficiary.' || p_decision,
    jsonb_build_object('reason', nullif(btrim(p_reason), ''))
  );
end;
$payout_review$;

revoke all on function public.admin_review_marketplace_payout_beneficiary(uuid,text,text) from public, anon;
grant execute on function public.admin_review_marketplace_payout_beneficiary(uuid,text,text) to authenticated;


commit;
