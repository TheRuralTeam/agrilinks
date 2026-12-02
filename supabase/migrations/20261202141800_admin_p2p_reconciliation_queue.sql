begin;

create or replace function public.guard_p2p_completion_requires_beneficiary_and_bank_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.status is distinct from 'completed' and new.status = 'completed' then
    if new.buyer_payment_proof_path is null
      or new.buyer_payment_proof_uploaded_at is null
      or new.beneficiary_receipt_confirmed_at is null
      or new.beneficiary_receipt_confirmed_by is null
      or not exists (
        select 1
        from public.p2p_beneficiaries beneficiary
        where beneficiary.id = new.beneficiary_id
          and beneficiary.user_id = new.beneficiary_receipt_confirmed_by
      ) then
      raise exception 'P2P_BENEFICIARY_RECEIPT_CONFIRMATION_REQUIRED'
        using errcode = '23514';
    end if;

    if nullif(btrim(new.bank_credit_reference), '') is null
      or nullif(btrim(new.bank_evidence_reference), '') is null
      or new.bank_credited_amount is distinct from new.amount
      or new.bank_credited_at is null
      or new.bank_credited_at < new.created_at
      or new.bank_reconciled_by is null
      or new.bank_reconciled_at is null then
      raise exception 'P2P_BANK_RECONCILIATION_REQUIRED'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_guard_p2p_completion_requires_beneficiary_and_bank_confirmation
  on public.p2p_orders;
create trigger trg_guard_p2p_completion_requires_beneficiary_and_bank_confirmation
before update of status on public.p2p_orders
for each row
execute function public.guard_p2p_completion_requires_beneficiary_and_bank_confirmation();
revoke all on function public.guard_p2p_completion_requires_beneficiary_and_bank_confirmation()
  from public, anon, authenticated;

create or replace function public.guard_pre_order_p2p_payment_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.payment_status is distinct from 'paid'
    or old.payment_status is not distinct from new.payment_status then
    return new;
  end if;

  if exists (
    select 1
    from public.payment_intents intent
    where intent.pre_order_id = new.id
      and intent.user_id = new.user_id
      and intent.purpose = 'p2p_payment'
      and intent.status = 'succeeded'
  ) and not exists (
    select 1
    from public.p2p_orders order_row
    where order_row.pre_order_id = new.id
      and order_row.buyer_id = new.user_id
      and order_row.status = 'completed'
      and order_row.buyer_payment_proof_path is not null
      and order_row.buyer_payment_proof_uploaded_at is not null
      and order_row.beneficiary_receipt_confirmed_at is not null
      and order_row.bank_credit_reference is not null
      and order_row.bank_evidence_reference is not null
      and order_row.bank_credited_amount = order_row.amount
      and order_row.bank_credited_at is not null
      and order_row.bank_reconciled_by is not null
      and order_row.bank_reconciled_at is not null
  ) then
    raise exception 'P2P_BANK_RECONCILIATION_REQUIRED'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_guard_pre_order_p2p_payment_release on public.pre_orders;
create trigger trg_guard_pre_order_p2p_payment_release
before update of payment_status on public.pre_orders
for each row
execute function public.guard_pre_order_p2p_payment_release();
revoke all on function public.guard_pre_order_p2p_payment_release()
  from public, anon, authenticated;

create or replace function public.admin_list_p2p_orders_ready_for_reconciliation()
returns table (
  p2p_order_id uuid,
  pre_order_id uuid,
  buyer_id uuid,
  beneficiary_id uuid,
  amount numeric,
  currency text,
  transfer_reference text,
  proof_path text,
  proof_uploaded_at timestamptz,
  beneficiary_confirmed_at timestamptz,
  beneficiary_note text,
  account_holder text,
  account_identifier text,
  source_bank_name text,
  source_account_last4 text,
  source_holder_declared text,
  source_transfer_at timestamptz,
  submitted_at timestamptz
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
  select order_row.id,
    order_row.pre_order_id,
    order_row.buyer_id,
    order_row.beneficiary_id,
    order_row.amount,
    order_row.currency::text,
    order_row.transfer_reference,
    order_row.buyer_payment_proof_path,
    order_row.buyer_payment_proof_uploaded_at,
    order_row.beneficiary_receipt_confirmed_at,
    order_row.beneficiary_note,
    trace.destination_holder_snapshot,
    trace.destination_account_identifier_snapshot,
    trace.source_bank_name,
    trace.source_account_last4,
    trace.source_holder_declared,
    trace.source_transfer_at,
    order_row.submitted_at
  from public.p2p_orders order_row
  join public.p2p_beneficiaries beneficiary
    on beneficiary.id = order_row.beneficiary_id
    and beneficiary.user_id = order_row.beneficiary_receipt_confirmed_by
  join public.p2p_fund_traces trace
    on trace.p2p_order_id = order_row.id
    and trace.payment_intent_id = order_row.payment_intent_id
  where order_row.status = 'under_review'
    and order_row.payment_channel = 'bank_transfer'
    and order_row.currency = 'AOA'
    and order_row.pre_order_id is not null
    and order_row.payment_intent_id is not null
    and order_row.buyer_payment_proof_path is not null
    and order_row.buyer_payment_proof_uploaded_at is not null
    and order_row.beneficiary_receipt_confirmed_at is not null
    and not exists (
      select 1 from public.p2p_disputes dispute
      where dispute.p2p_order_id = order_row.id
        and dispute.resolved_at is null
    )
  order by order_row.beneficiary_receipt_confirmed_at asc;
end;
$function$;

revoke all on function public.admin_list_p2p_orders_ready_for_reconciliation()
  from public, anon;
grant execute on function public.admin_list_p2p_orders_ready_for_reconciliation()
  to authenticated;

commit;
