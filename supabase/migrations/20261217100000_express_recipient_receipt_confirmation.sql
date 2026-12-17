-- Track an explicit "not yet received" decision for direct Multicaixa Express payments.
-- This event never marks an order as paid; only independent bank-credit reconciliation can do that.
begin;

create schema if not exists private;

create table if not exists private.authorized_payment_receipt_reviews (
  id uuid primary key default gen_random_uuid(),
  payment_intent_id uuid not null references public.payment_intents(id) on delete restrict,
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  decision text not null check (decision in ('not_received')),
  reviewer_note text not null check (length(btrim(reviewer_note)) between 5 and 500),
  reviewed_at timestamptz not null default now()
);

create index if not exists authorized_payment_receipt_reviews_latest_idx
  on private.authorized_payment_receipt_reviews(payment_intent_id, reviewed_at desc);

revoke all on table private.authorized_payment_receipt_reviews from public, anon, authenticated, service_role;

create or replace function public.admin_record_authorized_recipient_payment_not_received(
  p_intent_id uuid,
  p_reviewer_note text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_intent public.payment_intents%rowtype;
  v_latest private.authorized_payment_receipt_reviews%rowtype;
begin
  perform public.assert_payment_admin();

  if p_intent_id is null
     or nullif(btrim(p_reviewer_note), '') is null
     or length(btrim(p_reviewer_note)) < 5
     or length(btrim(p_reviewer_note)) > 500 then
    raise exception 'RECIPIENT_RECEIPT_REVIEW_NOTE_REQUIRED' using errcode = '22023';
  end if;

  select *
  into v_intent
  from public.payment_intents
  where id = p_intent_id
  for update;

  if not found then
    raise exception 'PAYMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_intent.provider_id <> 'agrilink_authorized_recipient'
     or v_intent.purpose <> 'order_payment'
     or v_intent.status <> 'processing'
     or v_intent.provider_reference is null
     or v_intent.payment_proof_path is null
     or v_intent.payment_proof_submitted_at is null
     or lower(coalesce(v_intent.financial_snapshot #>> '{recipient_snapshot,channel}', '')) <> 'multicaixa_express' then
    raise exception 'EXPRESS_PAYMENT_NOT_READY_FOR_RECEIPT_REVIEW' using errcode = '22023';
  end if;

  if v_intent.user_id = auth.uid() then
    raise exception 'PAYER_CANNOT_REVIEW_OWN_PAYMENT' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.authorized_payment_reconciliations r
    where r.payment_intent_id = v_intent.id
  ) then
    raise exception 'PAYMENT_ALREADY_RECONCILED' using errcode = '23505';
  end if;

  select *
  into v_latest
  from private.authorized_payment_receipt_reviews
  where payment_intent_id = v_intent.id
  order by reviewed_at desc
  limit 1;

  if found
     and v_latest.reviewer_id = auth.uid()
     and v_latest.reviewer_note = btrim(p_reviewer_note)
     and v_latest.reviewed_at > now() - interval '30 seconds' then
    return true;
  end if;

  insert into private.authorized_payment_receipt_reviews(
    payment_intent_id, reviewer_id, decision, reviewer_note
  ) values (
    v_intent.id, auth.uid(), 'not_received', btrim(p_reviewer_note)
  );

  insert into public.audit_logs(user_id, action, event_type, details)
  values (
    auth.uid(),
    'payment_intent.recipient_reported_not_received',
    'PAYMENT_RECIPIENT_NOT_RECEIVED',
    jsonb_build_object(
      'payment_intent_id', v_intent.id,
      'pre_order_id', v_intent.pre_order_id,
      'recipient_channel', 'multicaixa_express',
      'decision', 'not_received'
    )
  );

  return true;
end;
$function$;

create or replace function public.admin_list_pending_manual_payment_reconciliations()
returns table(
  payment_intent_id uuid,
  pre_order_id uuid,
  buyer_id uuid,
  amount numeric,
  currency text,
  buyer_transfer_reference text,
  financial_snapshot jsonb,
  submitted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  perform public.assert_payment_admin();

  return query
  select
    pi.id,
    pi.pre_order_id,
    pi.user_id,
    pi.amount,
    pi.currency::text,
    pi.provider_reference,
    coalesce(pi.financial_snapshot, '{}'::jsonb)
      || jsonb_build_object(
        'recipient_receipt_review',
        case when latest_review.id is null then null else jsonb_build_object(
          'decision', latest_review.decision,
          'reviewer_note', latest_review.reviewer_note,
          'reviewer_id', latest_review.reviewer_id,
          'reviewed_at', latest_review.reviewed_at
        ) end
      ),
    coalesce(pi.payment_proof_submitted_at, pi.updated_at)
  from public.payment_intents pi
  left join lateral (
    select r.id, r.decision, r.reviewer_note, r.reviewer_id, r.reviewed_at
    from private.authorized_payment_receipt_reviews r
    where r.payment_intent_id = pi.id
    order by r.reviewed_at desc
    limit 1
  ) latest_review on true
  where pi.provider_id = 'agrilink_authorized_recipient'
    and pi.purpose = 'order_payment'
    and pi.status = 'processing'
    and pi.provider_reference is not null
  order by coalesce(pi.payment_proof_submitted_at, pi.updated_at) asc;
end;
$function$;

-- A buyer proof is mandatory before the intent can be marked successful.
-- The reconciliation row must already exist in the same transaction.
create or replace function private.guard_authorized_recipient_payment_success()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.provider_id = 'agrilink_authorized_recipient'
     and new.purpose = 'order_payment'
     and new.status = 'succeeded'
     and old.status is distinct from new.status then
    if new.payment_proof_path is null or new.payment_proof_submitted_at is null then
      raise exception 'BUYER_PAYMENT_PROOF_REQUIRED' using errcode = '23514';
    end if;

    if not exists (
      select 1
      from public.authorized_payment_reconciliations r
      where r.payment_intent_id = new.id
    ) then
      raise exception 'INDEPENDENT_BANK_RECONCILIATION_REQUIRED' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists guard_authorized_recipient_payment_success on public.payment_intents;
create trigger guard_authorized_recipient_payment_success
before update of status on public.payment_intents
for each row
execute function private.guard_authorized_recipient_payment_success();

revoke all on function private.guard_authorized_recipient_payment_success() from public, anon, authenticated, service_role;
revoke all on function public.admin_record_authorized_recipient_payment_not_received(uuid, text) from public, anon;
grant execute on function public.admin_record_authorized_recipient_payment_not_received(uuid, text) to authenticated;

commit;
