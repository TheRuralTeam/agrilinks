begin;

alter table public.payment_intents
  add column if not exists financial_snapshot jsonb;

create table if not exists public.marketplace_payment_terms (
  pre_order_id uuid primary key references public.pre_orders(id) on delete restrict,
  supplier_commission_rate numeric(4,2) not null default 10.00
    check (supplier_commission_rate = 10.00),
  freight_commission_rate numeric(4,2) not null
    check (freight_commission_rate between 8.00 and 10.00),
  configured_by uuid not null references auth.users(id) on delete restrict,
  configured_at timestamptz not null default now()
);

alter table public.marketplace_payment_terms enable row level security;
revoke all on public.marketplace_payment_terms from public, anon, authenticated;

create table if not exists public.authorized_payment_reconciliations (
  id uuid primary key default gen_random_uuid(),
  payment_intent_id uuid not null unique references public.payment_intents(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete restrict,
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  buyer_transfer_reference text not null,
  bank_credit_reference text not null unique,
  credited_amount numeric(15,2) not null check (credited_amount > 0),
  currency char(3) not null check (currency = 'AOA'),
  recipient_id uuid not null references public.payment_authorized_recipients(id) on delete restrict,
  credited_at timestamptz not null,
  evidence_reference text not null,
  reviewer_note text,
  reconciled_at timestamptz not null default now(),
  check (buyer_id <> reviewer_id)
);

alter table public.authorized_payment_reconciliations enable row level security;
revoke all on public.authorized_payment_reconciliations from public, anon, authenticated;

create or replace function public.prevent_payment_snapshot_mutation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if new.financial_snapshot is not null and (
    new.financial_snapshot->>'payment_intent_id' is distinct from new.id::text
    or new.financial_snapshot->>'pre_order_id' is distinct from new.pre_order_id::text
    or new.financial_snapshot->>'buyer_id' is distinct from new.user_id::text
    or (new.financial_snapshot->>'total_amount')::numeric is distinct from new.amount
    or new.financial_snapshot->>'currency' is distinct from new.currency::text
  ) then
    raise exception 'INVALID_FINANCIAL_SNAPSHOT' using errcode = '23514';
  end if;

  if old.financial_snapshot is not null and (
    new.financial_snapshot is distinct from old.financial_snapshot
    or new.user_id is distinct from old.user_id
    or new.pre_order_id is distinct from old.pre_order_id
    or new.amount is distinct from old.amount
    or new.currency is distinct from old.currency
    or new.provider_id is distinct from old.provider_id
    or new.purpose is distinct from old.purpose
  ) then
    raise exception 'PAYMENT_FINANCIAL_SNAPSHOT_IMMUTABLE' using errcode = '23514';
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_prevent_payment_snapshot_mutation on public.payment_intents;
create trigger trg_prevent_payment_snapshot_mutation
before update on public.payment_intents
for each row execute function public.prevent_payment_snapshot_mutation();
revoke all on function public.prevent_payment_snapshot_mutation() from public, anon, authenticated;

create or replace function public.admin_list_marketplace_commission_candidates()
returns table (
  pre_order_id uuid,
  product_total numeric,
  freight_total numeric,
  driver_id uuid,
  freight_commission_rate numeric,
  configured_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  perform public.assert_payment_admin();
  return query
  select po.id,
         round(po.total_price, 2),
         round(fl.driver_offered_price, 2),
         fl.driver_id,
         terms.freight_commission_rate,
         terms.configured_at
  from public.pre_orders po
  join lateral (
    select candidate.*
    from public.freight_loads candidate
    where candidate.pre_order_id = po.id
    order by candidate.created_at desc
    limit 1
  ) fl on true
  left join public.marketplace_payment_terms terms on terms.pre_order_id = po.id
  where po.status = 'accepted'
    and coalesce(po.payment_status, 'unpaid') = 'unpaid'
    and fl.driver_id is not null
    and fl.driver_quote_status = 'approved'
    and fl.buyer_quote_approved is true
    and fl.supplier_quote_approved is true
    and fl.driver_offered_price > 0
    and not exists (
      select 1 from public.payment_intents pi
      where pi.pre_order_id = po.id
    )
  order by po.created_at desc;
end;
$function$;

create or replace function public.admin_set_marketplace_freight_commission_rate(
  p_pre_order_id uuid,
  p_rate numeric
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_previous_rate numeric(4,2);
begin
  perform public.assert_payment_admin();
  if p_pre_order_id is null or p_rate is null
     or p_rate < 8.00 or p_rate > 10.00
     or round(p_rate, 2) <> p_rate then
    raise exception 'FREIGHT_COMMISSION_RATE_MUST_BE_8_TO_10' using errcode = '22023';
  end if;

  select * into v_order
  from public.pre_orders
  where id = p_pre_order_id
  for update;
  if not found or v_order.status <> 'accepted'
     or coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' then
    raise exception 'PRE_ORDER_NOT_ELIGIBLE_FOR_FINANCIAL_TERMS' using errcode = '22023';
  end if;

  if exists (select 1 from public.payment_intents pi where pi.pre_order_id = p_pre_order_id) then
    raise exception 'PAYMENT_INTENT_ALREADY_EXISTS' using errcode = '23505';
  end if;

  select * into v_load
  from public.freight_loads
  where pre_order_id = p_pre_order_id
  order by created_at desc
  limit 1
  for update;
  if not found or v_load.driver_id is null
     or v_load.driver_quote_status is distinct from 'approved'
     or v_load.buyer_quote_approved is distinct from true
     or v_load.supplier_quote_approved is distinct from true
     or v_load.driver_offered_price is null
     or v_load.driver_offered_price <= 0 then
    raise exception 'APPROVED_FREIGHT_QUOTE_REQUIRED' using errcode = '22023';
  end if;

  select freight_commission_rate into v_previous_rate
  from public.marketplace_payment_terms
  where pre_order_id = p_pre_order_id;

  insert into public.marketplace_payment_terms (
    pre_order_id, supplier_commission_rate, freight_commission_rate,
    configured_by, configured_at
  )
  values (p_pre_order_id, 10.00, p_rate, auth.uid(), now())
  on conflict (pre_order_id) do update
  set freight_commission_rate = excluded.freight_commission_rate,
      configured_by = excluded.configured_by,
      configured_at = excluded.configured_at;

  insert into public.audit_logs(user_id, action, event_type, details)
  values (
    auth.uid(),
    'marketplace_payment_terms.configured',
    'MARKETPLACE_PAYMENT_TERMS_CONFIGURED',
    jsonb_build_object(
      'pre_order_id', p_pre_order_id,
      'supplier_commission_rate', 10.00,
      'freight_commission_rate', p_rate,
      'previous_freight_commission_rate', v_previous_rate
    )
  );
  return true;
end;
$function$;

create or replace function public.get_marketplace_checkout_summary(p_pre_order_id uuid)
returns table (
  pre_order_id uuid,
  product_total numeric,
  freight_total numeric,
  total numeric,
  currency text,
  payment_ready boolean,
  reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_freight numeric := 0;
  v_recipient_ready boolean := false;
begin
  select * into v_order
  from public.pre_orders
  where id = p_pre_order_id and user_id = auth.uid();
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002'; end if;

  if v_order.status <> 'accepted' then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'WAITING_SELLER_ACCEPTANCE'::text;
    return;
  end if;
  if coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'ORDER_PAYMENT_NOT_UNPAID'::text;
    return;
  end if;
  if exists (
    select 1 from public.payment_intents pi
    where pi.pre_order_id = v_order.id and pi.status in ('created','pending','processing')
  ) then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'PAYMENT_ALREADY_IN_PROGRESS'::text;
    return;
  end if;

  select fl.* into v_load
  from public.freight_loads fl
  where fl.pre_order_id = v_order.id
  order by created_at desc
  limit 1;
  if not found then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'WAITING_FREIGHT_QUOTE'::text;
    return;
  end if;
  if v_load.driver_id is null
     or v_load.driver_quote_status is distinct from 'approved'
     or v_load.buyer_quote_approved is distinct from true
     or v_load.supplier_quote_approved is distinct from true
     or v_load.driver_offered_price is null
     or v_load.driver_offered_price <= 0 then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'WAITING_FREIGHT_NEGOTIATION'::text;
    return;
  end if;
  v_freight := round(v_load.driver_offered_price, 2);

  if not exists (
    select 1 from public.marketplace_payment_terms terms
    where terms.pre_order_id = v_order.id
      and terms.supplier_commission_rate = 10.00
      and terms.freight_commission_rate between 8.00 and 10.00
  ) then
    return query select v_order.id, v_order.total_price, v_freight,
      v_order.total_price + v_freight, 'AOA'::text, false, 'FINANCIAL_TERMS_REQUIRED'::text;
    return;
  end if;

  select exists (
    select 1 from public.payment_authorized_recipients r
    where r.active is true and r.verified_at is not null
      and r.archived_at is null
      and (r.max_amount is null or r.max_amount >= v_order.total_price + v_freight)
  ) into v_recipient_ready;

  return query select v_order.id, round(v_order.total_price, 2), v_freight,
    round(v_order.total_price, 2) + v_freight, 'AOA'::text,
    v_recipient_ready,
    case when not v_recipient_ready
      then 'WAITING_PAYMENT_RECIPIENT' else 'READY' end;
end;
$function$;

drop function if exists public.get_marketplace_payment_recipients(uuid);
create or replace function public.get_marketplace_payment_recipients(p_pre_order_id uuid)
returns table (
  id uuid,
  display_name text,
  channel text,
  account_identifier text,
  account_holder text,
  instructions text,
  currency text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_total numeric;
begin
  select * into v_order
  from public.pre_orders
  where id = p_pre_order_id and user_id = auth.uid();
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_order.status <> 'accepted'
     or coalesce(v_order.payment_status, 'unpaid') <> 'unpaid'
     or exists (
       select 1 from public.payment_intents pi
       where pi.pre_order_id = v_order.id and pi.status in ('created','pending','processing')
     )
     or not exists (
       select 1 from public.marketplace_payment_terms terms
       where terms.pre_order_id = v_order.id
     ) then
    return;
  end if;

  select fl.* into v_load
  from public.freight_loads fl
  where fl.pre_order_id = v_order.id
  order by created_at desc
  limit 1;
  if not found or v_load.driver_id is null
     or v_load.driver_quote_status is distinct from 'approved'
     or v_load.buyer_quote_approved is distinct from true
     or v_load.supplier_quote_approved is distinct from true
     or v_load.driver_offered_price is null
     or v_load.driver_offered_price <= 0 then
    return;
  end if;
  v_total := round(v_order.total_price, 2) + round(v_load.driver_offered_price, 2);

  return query
  select r.id, r.display_name, r.channel, r.account_identifier,
    r.account_holder, r.instructions, r.currency
  from public.payment_authorized_recipients r
  where r.active is true and r.verified_at is not null and r.archived_at is null
    and (r.max_amount is null or r.max_amount >= v_total)
  order by r.sort_order, r.display_name;
end;
$function$;

drop function if exists public.create_authorized_recipient_payment_intent(uuid,uuid,uuid);
create or replace function public.create_authorized_recipient_payment_intent(
  p_pre_order_id uuid,
  p_recipient_id uuid,
  p_idempotency_key uuid
)
returns table (
  intent_id uuid,
  pre_order_id uuid,
  amount numeric,
  currency text,
  status text,
  recipient_id uuid,
  recipient_name text,
  account_identifier text,
  channel text,
  bank_name text,
  account_holder text,
  instructions text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_rec public.payment_authorized_recipients%rowtype;
  v_intent public.payment_intents%rowtype;
  v_terms public.marketplace_payment_terms%rowtype;
  v_supplier_id uuid;
  v_product numeric(15,2);
  v_freight numeric(15,2);
  v_total numeric(15,2);
  v_supplier_fee numeric(15,2);
  v_freight_fee numeric(15,2);
  v_intent_id uuid := gen_random_uuid();
  v_snapshot jsonb;
  v_recipient_snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_pre_order_id is null or p_recipient_id is null or p_idempotency_key is null then
    raise exception 'INVALID_PAYMENT_REQUEST' using errcode = '22023';
  end if;

  select * into v_order
  from public.pre_orders
  where id = p_pre_order_id and user_id = auth.uid()
  for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002'; end if;

  select * into v_intent
  from public.payment_intents
  where user_id = auth.uid() and idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_intent.pre_order_id is distinct from p_pre_order_id
       or v_intent.provider_id is distinct from 'agrilink_authorized_recipient'
       or v_intent.purpose is distinct from 'order_payment'
       or v_intent.financial_snapshot is null
       or v_intent.financial_snapshot->>'recipient_id' is distinct from p_recipient_id::text then
      raise exception 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' using errcode = '22023';
    end if;
    v_recipient_snapshot := v_intent.financial_snapshot->'recipient_snapshot';
    return query select v_intent.id, v_intent.pre_order_id, v_intent.amount,
      v_intent.currency::text, v_intent.status, p_recipient_id,
      v_recipient_snapshot->>'display_name',
      v_recipient_snapshot->>'account_identifier',
      v_recipient_snapshot->>'channel',
      v_recipient_snapshot->>'bank_name',
      v_recipient_snapshot->>'account_holder',
      v_recipient_snapshot->>'instructions';
    return;
  end if;

  if v_order.status <> 'accepted' then raise exception 'CHECKOUT_NOT_READY' using errcode = '22023'; end if;
  if coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' then
    raise exception 'ORDER_PAYMENT_NOT_UNPAID' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.payment_intents pi
    where pi.pre_order_id = p_pre_order_id and pi.status in ('created','pending','processing')
  ) then
    raise exception 'PAYMENT_INTENT_ALREADY_EXISTS' using errcode = '23505';
  end if;

  select * into v_load
  from public.freight_loads
  where pre_order_id = p_pre_order_id
  order by created_at desc
  limit 1
  for update;
  if not found or v_load.driver_id is null
     or v_load.driver_quote_status is distinct from 'approved'
     or v_load.buyer_quote_approved is distinct from true
     or v_load.supplier_quote_approved is distinct from true
     or v_load.driver_offered_price is null
     or v_load.driver_offered_price <= 0 then
    raise exception 'APPROVED_FREIGHT_QUOTE_REQUIRED' using errcode = '22023';
  end if;

  select * into v_terms
  from public.marketplace_payment_terms
  where pre_order_id = p_pre_order_id
  for share;
  if not found then raise exception 'FINANCIAL_TERMS_REQUIRED' using errcode = '22023'; end if;

  select p.user_id into v_supplier_id
  from public.products p
  where p.id = v_order.product_id;
  if v_supplier_id is null or v_supplier_id = auth.uid() then
    raise exception 'VALID_SUPPLIER_NOT_FOUND' using errcode = '23514';
  end if;

  v_product := round(v_order.total_price, 2);
  v_freight := round(v_load.driver_offered_price, 2);
  v_total := v_product + v_freight;
  v_supplier_fee := round(v_product * v_terms.supplier_commission_rate / 100, 2);
  v_freight_fee := round(v_freight * v_terms.freight_commission_rate / 100, 2);
  if v_product <= 0 or v_freight <= 0 or v_total <= 0
     or v_supplier_fee >= v_product or v_freight_fee >= v_freight then
    raise exception 'INVALID_FINANCIAL_TOTALS' using errcode = '22023';
  end if;

  select * into v_rec
  from public.payment_authorized_recipients r
  where r.id = p_recipient_id
    and r.active is true
    and r.verified_at is not null
    and r.archived_at is null
    and (r.max_amount is null or r.max_amount >= v_total)
  for update;
  if not found then raise exception 'PAYMENT_RECIPIENT_UNAVAILABLE' using errcode = '22023'; end if;

  v_recipient_snapshot := jsonb_build_object(
    'recipient_id', v_rec.id,
    'display_name', v_rec.display_name,
    'channel', v_rec.channel,
    'bank_name', v_rec.bank_name,
    'account_identifier', v_rec.account_identifier,
    'account_holder', v_rec.account_holder,
    'instructions', v_rec.instructions,
    'currency', v_rec.currency,
    'captured_at', now()
  );
  v_snapshot := jsonb_build_object(
    'payment_intent_id', v_intent_id,
    'pre_order_id', v_order.id,
    'buyer_id', auth.uid(),
    'product_id', v_order.product_id,
    'supplier_id', v_supplier_id,
    'freight_load_id', v_load.id,
    'driver_id', v_load.driver_id,
    'product_gross', v_product,
    'freight_gross', v_freight,
    'total_amount', v_total,
    'currency', 'AOA',
    'supplier_commission_rate', v_terms.supplier_commission_rate,
    'supplier_commission_amount', v_supplier_fee,
    'supplier_net_amount', v_product - v_supplier_fee,
    'freight_commission_rate', v_terms.freight_commission_rate,
    'freight_commission_amount', v_freight_fee,
    'driver_net_amount', v_freight - v_freight_fee,
    'platform_fee_amount', v_supplier_fee + v_freight_fee,
    'recipient_id', v_rec.id,
    'recipient_snapshot', v_recipient_snapshot,
    'captured_at', now()
  );

  insert into public.payment_intents (
    id, user_id, provider_id, idempotency_key, amount, currency, status,
    purpose, description, provider_payload, financial_snapshot,
    refunded_amount, pre_order_id
  )
  values (
    v_intent_id, auth.uid(), 'agrilink_authorized_recipient', p_idempotency_key,
    v_total, 'AOA', 'pending', 'order_payment',
    'Pagamento AgriLink por beneficiário oficial',
    jsonb_build_object('recipient_id', v_rec.id, 'recipient_name', v_rec.display_name,
      'recipient_snapshot', v_recipient_snapshot),
    v_snapshot, 0, p_pre_order_id
  )
  returning * into v_intent;

  insert into public.payment_attempts (
    payment_intent_id, provider_id, attempt_number, status, request_payload, response_payload
  )
  values (
    v_intent.id, 'agrilink_authorized_recipient', 1, 'pending',
    jsonb_build_object('recipient_id', v_rec.id, 'recipient_snapshot', v_recipient_snapshot),
    '{}'::jsonb
  );

  return query select v_intent.id, v_intent.pre_order_id, v_intent.amount,
    v_intent.currency::text, v_intent.status, v_rec.id, v_rec.display_name,
    v_rec.account_identifier, v_rec.channel, v_rec.bank_name,
    v_rec.account_holder, v_rec.instructions;
end;
$function$;

drop function if exists public.submit_authorized_recipient_payment_proof(uuid,text,text);
create or replace function public.submit_authorized_recipient_payment_proof(
  p_intent_id uuid,
  p_transfer_reference text,
  p_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_intent public.payment_intents%rowtype;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into v_intent
  from public.payment_intents
  where id = p_intent_id and user_id = auth.uid()
  for update;
  if not found then raise exception 'PAYMENT_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_intent.provider_id <> 'agrilink_authorized_recipient'
     or v_intent.status not in ('pending','processing') then
    raise exception 'PAYMENT_NOT_ELIGIBLE' using errcode = '22023';
  end if;

  if v_intent.expires_at is not null and v_intent.expires_at <= now() then
    update public.payment_intents
    set status = 'expired', failure_code = 'PAYMENT_INTENT_EXPIRED', updated_at = now()
    where id = v_intent.id;
    update public.payment_attempts
    set status = 'expired', completed_at = now(), updated_at = now()
    where payment_intent_id = v_intent.id and attempt_number = 1;
    insert into public.audit_logs(user_id, action, event_type, details)
    values (auth.uid(), 'payment_intent.expired', 'PAYMENT_INTENT_EXPIRED',
      jsonb_build_object('payment_intent_id', v_intent.id, 'pre_order_id', v_intent.pre_order_id));
    return false;
  end if;

  if p_transfer_reference is null or length(btrim(p_transfer_reference)) not between 3 and 255 then
    raise exception 'TRANSFER_REFERENCE_REQUIRED' using errcode = '22023';
  end if;

  update public.payment_intents
  set provider_reference = btrim(p_transfer_reference),
      status = 'processing',
      provider_payload = coalesce(provider_payload, '{}'::jsonb)
        || jsonb_build_object('payer_note', left(coalesce(p_note, ''), 500)),
      updated_at = now()
  where id = v_intent.id;
  update public.payment_attempts
  set status = 'processing',
      request_payload = coalesce(request_payload, '{}'::jsonb)
        || jsonb_build_object('transfer_reference', btrim(p_transfer_reference),
          'payer_note', left(coalesce(p_note, ''), 500)),
      updated_at = now()
  where payment_intent_id = v_intent.id and attempt_number = 1;
  return true;
end;
$function$;

create or replace function public.admin_list_pending_manual_payment_reconciliations()
returns table (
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
  select pi.id, pi.pre_order_id, pi.user_id, pi.amount,
    pi.currency::text, pi.provider_reference, pi.financial_snapshot, pi.updated_at
  from public.payment_intents pi
  where pi.provider_id = 'agrilink_authorized_recipient'
    and pi.purpose = 'order_payment'
    and pi.status = 'processing'
    and pi.provider_reference is not null
  order by pi.updated_at asc;
end;
$function$;

create or replace function public.admin_confirm_authorized_recipient_payment(
  p_intent_id uuid,
  p_bank_credit_reference text,
  p_credited_amount numeric,
  p_currency text,
  p_recipient_id uuid,
  p_credited_at timestamptz,
  p_evidence_reference text,
  p_reviewer_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_reconciliation_id uuid;
  v_existing public.authorized_payment_reconciliations%rowtype;
begin
  perform public.assert_payment_admin();
  if p_intent_id is null
     or nullif(btrim(p_bank_credit_reference), '') is null
     or length(btrim(p_bank_credit_reference)) > 255
     or p_credited_amount is null
     or nullif(upper(btrim(p_currency)), '') is null
     or p_recipient_id is null
     or p_credited_at is null
     or p_credited_at > now()
     or nullif(btrim(p_evidence_reference), '') is null
     or length(btrim(p_evidence_reference)) > 500 then
    raise exception 'STRUCTURED_BANK_CREDIT_EVIDENCE_REQUIRED' using errcode = '22023';
  end if;

  select * into v_intent
  from public.payment_intents
  where id = p_intent_id
  for update;
  if not found then raise exception 'PAYMENT_NOT_FOUND' using errcode = 'P0002'; end if;

  select * into v_existing
  from public.authorized_payment_reconciliations
  where payment_intent_id = p_intent_id;
  if found then
    if v_existing.reviewer_id = auth.uid()
       and v_existing.bank_credit_reference = btrim(p_bank_credit_reference)
       and v_existing.credited_amount = round(p_credited_amount, 2)
       and v_existing.currency = upper(btrim(p_currency))
       and v_existing.recipient_id = p_recipient_id
       and v_existing.evidence_reference = btrim(p_evidence_reference) then
      return true;
    end if;
    raise exception 'PAYMENT_ALREADY_RECONCILED' using errcode = '23505';
  end if;

  if v_intent.provider_id <> 'agrilink_authorized_recipient'
     or v_intent.purpose <> 'order_payment'
     or v_intent.status <> 'processing'
     or v_intent.provider_reference is null
     or v_intent.financial_snapshot is null then
    raise exception 'PAYMENT_NOT_READY_FOR_RECONCILIATION' using errcode = '22023';
  end if;
  if auth.uid() = v_intent.user_id then
    raise exception 'PAYER_CANNOT_RECONCILE_OWN_PAYMENT' using errcode = '42501';
  end if;

  v_snapshot := v_intent.financial_snapshot;
  if round(p_credited_amount, 2) <> round(v_intent.amount, 2)
     or upper(btrim(p_currency)) <> v_intent.currency::text
     or p_recipient_id::text is distinct from v_snapshot->>'recipient_id' then
    raise exception 'BANK_CREDIT_DOES_NOT_MATCH_PAYMENT_SNAPSHOT' using errcode = '23514';
  end if;

  if v_intent.expires_at is not null and v_intent.expires_at <= now() then
    update public.payment_intents
    set status = 'expired', failure_code = 'PAYMENT_INTENT_EXPIRED', updated_at = now()
    where id = v_intent.id;
    update public.payment_attempts
    set status = 'expired', completed_at = now(), updated_at = now()
    where payment_intent_id = v_intent.id and attempt_number = 1;
    insert into public.audit_logs(user_id, action, event_type, details)
    values (auth.uid(), 'payment_intent.expired', 'PAYMENT_INTENT_EXPIRED',
      jsonb_build_object('payment_intent_id', v_intent.id, 'pre_order_id', v_intent.pre_order_id));
    return false;
  end if;

  insert into public.authorized_payment_reconciliations (
    payment_intent_id, buyer_id, reviewer_id, buyer_transfer_reference,
    bank_credit_reference, credited_amount, currency, recipient_id,
    credited_at, evidence_reference, reviewer_note
  )
  values (
    v_intent.id, v_intent.user_id, auth.uid(), v_intent.provider_reference,
    btrim(p_bank_credit_reference), round(p_credited_amount, 2), upper(btrim(p_currency)),
    p_recipient_id, p_credited_at, btrim(p_evidence_reference),
    nullif(left(btrim(coalesce(p_reviewer_note, '')), 1000), '')
  )
  returning id into v_reconciliation_id;

  update public.payment_intents
  set status = 'succeeded', completed_at = now(), succeeded_at = now(), updated_at = now()
  where id = v_intent.id;
  update public.payment_attempts
  set status = 'succeeded',
      response_payload = coalesce(response_payload, '{}'::jsonb)
        || jsonb_build_object('reconciliation_id', v_reconciliation_id,
          'reviewed_by', auth.uid(), 'reviewed_at', now()),
      completed_at = now(), updated_at = now()
  where payment_intent_id = v_intent.id and attempt_number = 1;

  update public.pre_orders
  set payment_status = 'paid', updated_at = now()
  where id = v_intent.pre_order_id
    and user_id = v_intent.user_id
    and status = 'accepted'
    and coalesce(payment_status, 'unpaid') = 'unpaid';
  if not found then raise exception 'ORDER_NOT_PAYABLE' using errcode = '23514'; end if;

  insert into public.audit_logs(user_id, action, event_type, details)
  values (auth.uid(), 'payment_intent.reconciled', 'PAYMENT_CREDIT_INDEPENDENTLY_CONFIRMED',
    jsonb_build_object(
      'payment_intent_id', v_intent.id,
      'pre_order_id', v_intent.pre_order_id,
      'reconciliation_id', v_reconciliation_id,
      'bank_credit_reference', btrim(p_bank_credit_reference),
      'credited_amount', round(p_credited_amount, 2),
      'currency', upper(btrim(p_currency)),
      'recipient_id', p_recipient_id,
      'credited_at', p_credited_at
    ));
  return true;
end;
$function$;

create or replace function public.verify_authorized_recipient_payment(p_intent_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform public.assert_payment_admin();
  raise exception 'STRUCTURED_BANK_RECONCILIATION_REQUIRED'
    using errcode = '22023',
      hint = 'Use admin_confirm_authorized_recipient_payment with independent bank-credit evidence.';
end;
$function$;

create or replace function public.create_marketplace_payment_allocations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_snapshot jsonb;
  v_order_id uuid;
  v_supplier_id uuid;
  v_driver_id uuid;
  v_product_gross numeric(15,2);
  v_freight_gross numeric(15,2);
  v_supplier_net numeric(15,2);
  v_driver_net numeric(15,2);
  v_supplier_fee numeric(15,2);
  v_freight_fee numeric(15,2);
  v_expected_total numeric(15,2);
begin
  if new.status <> 'succeeded' or old.status = 'succeeded'
     or new.purpose <> 'order_payment' then
    return new;
  end if;
  v_snapshot := new.financial_snapshot;
  if v_snapshot is null then
    raise exception 'IMMUTABLE_FINANCIAL_SNAPSHOT_REQUIRED' using errcode = '23514';
  end if;

  v_supplier_id := (v_snapshot->>'supplier_id')::uuid;
  v_driver_id := (v_snapshot->>'driver_id')::uuid;
  v_product_gross := round((v_snapshot->>'product_gross')::numeric, 2);
  v_freight_gross := round((v_snapshot->>'freight_gross')::numeric, 2);
  v_supplier_fee := round((v_snapshot->>'supplier_commission_amount')::numeric, 2);
  v_freight_fee := round((v_snapshot->>'freight_commission_amount')::numeric, 2);
  v_supplier_net := round((v_snapshot->>'supplier_net_amount')::numeric, 2);
  v_driver_net := round((v_snapshot->>'driver_net_amount')::numeric, 2);
  v_expected_total := round(v_product_gross + v_freight_gross, 2);

  if v_supplier_id is null or v_driver_id is null
     or v_product_gross is null or v_freight_gross is null
     or v_supplier_fee is null or v_freight_fee is null
     or v_supplier_net is null or v_driver_net is null
     or v_expected_total is null
     or v_product_gross <= 0 or v_freight_gross <= 0
     or v_supplier_fee + v_supplier_net <> v_product_gross
     or v_freight_fee + v_driver_net <> v_freight_gross
     or v_supplier_fee is distinct from round(v_product_gross * 10.00 / 100, 2)
     or v_freight_fee is distinct from round(
       v_freight_gross * (v_snapshot->>'freight_commission_rate')::numeric / 100, 2
     )
     or round(v_supplier_net + v_driver_net + v_supplier_fee + v_freight_fee, 2) <> v_expected_total
     or round(new.amount, 2) <> v_expected_total
     or new.currency is distinct from 'AOA'
     or (v_snapshot->>'supplier_commission_rate')::numeric <> 10.00
     or (v_snapshot->>'freight_commission_rate')::numeric not between 8.00 and 10.00 then
    raise exception 'PAYMENT_ALLOCATION_SNAPSHOT_DOES_NOT_RECONCILE' using errcode = '23514';
  end if;

  select o.id into v_order_id
  from public.orders o
  where o.pre_order_id = new.pre_order_id
  order by o.created_at desc nulls last
  limit 1;

  insert into public.payment_allocations (
    payment_intent_id, order_id, recipient_user_id, allocation_type,
    amount, currency, status, metadata
  )
  values
    (new.id, v_order_id, v_supplier_id, 'seller', v_supplier_net, 'AOA', 'blocked',
      jsonb_build_object('pre_order_id', new.pre_order_id,
        'freight_load_id', v_snapshot->>'freight_load_id',
        'gross_amount', v_product_gross,
        'commission_amount', v_supplier_fee,
        'commission_rate', 10.00,
        'allocation_basis', 'immutable_financial_snapshot',
        'release_gate', 'admin_release_after_reconciled_delivery')),
    (new.id, v_order_id, v_driver_id, 'driver', v_driver_net, 'AOA', 'blocked',
      jsonb_build_object('pre_order_id', new.pre_order_id,
        'freight_load_id', v_snapshot->>'freight_load_id',
        'gross_amount', v_freight_gross,
        'commission_amount', v_freight_fee,
        'commission_rate', (v_snapshot->>'freight_commission_rate')::numeric,
        'allocation_basis', 'immutable_financial_snapshot',
        'release_gate', 'admin_release_after_reconciled_delivery')),
    (new.id, v_order_id, null, 'platform_fee',
      round(v_supplier_fee + v_freight_fee, 2), 'AOA', 'blocked',
      jsonb_build_object('pre_order_id', new.pre_order_id,
        'freight_load_id', v_snapshot->>'freight_load_id',
        'supplier_fee_amount', v_supplier_fee,
        'freight_fee_amount', v_freight_fee,
        'supplier_fee_rate', 10.00,
        'freight_fee_rate', (v_snapshot->>'freight_commission_rate')::numeric,
        'allocation_basis', 'immutable_financial_snapshot'));

  if (select round(coalesce(sum(pa.amount), 0), 2)
      from public.payment_allocations pa
      where pa.payment_intent_id = new.id) <> v_expected_total then
    raise exception 'PERSISTED_PAYMENT_ALLOCATIONS_DO_NOT_RECONCILE' using errcode = '23514';
  end if;
  return new;
end;
$function$;

create or replace function public.create_freight_settlement_if_ready(p_freight_load_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_load record;
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_gross_amount numeric(15,2);
  v_commission numeric(15,2);
  v_driver_amount numeric(15,2);
  v_currency text;
begin
  select l.id, l.pre_order_id, l.driver_id, l.supplier_id, l.buyer_id,
         l.currency, l.driver_offered_price
  into v_load
  from public.freight_loads l
  where l.id = p_freight_load_id
    and l.status = 'delivered'
    and l.supplier_handover_confirmed_at is not null
    and l.driver_pickup_confirmed_at is not null
    and l.driver_delivery_confirmed_at is not null
    and l.buyer_receipt_confirmed_at is not null;
  if not found or v_load.driver_id is null or v_load.pre_order_id is null then
    raise exception 'EVIDENCE_BACKED_DELIVERY_REQUIRED' using errcode = '23514';
  end if;

  if not exists (
    select 1
    from public.freight_delivery_evidence de
    where de.freight_load_id = v_load.id
      and de.driver_id = v_load.driver_id
  ) then
    raise exception 'DRIVER_DELIVERY_EVIDENCE_REQUIRED' using errcode = '23514';
  end if;

  select pi.* into v_intent
  from public.payment_intents pi
  join public.authorized_payment_reconciliations r
    on r.payment_intent_id = pi.id
   and r.buyer_id = pi.user_id
   and r.credited_amount = round(pi.amount, 2)
   and r.currency = pi.currency
   and r.buyer_transfer_reference = pi.provider_reference
   and r.recipient_id::text = pi.financial_snapshot->>'recipient_id'
   and r.credited_at <= now()
  where pi.pre_order_id = v_load.pre_order_id
    and pi.user_id = v_load.buyer_id
    and pi.purpose = 'order_payment'
    and pi.status = 'succeeded'
    and pi.financial_snapshot->>'freight_load_id' = v_load.id::text
  order by pi.completed_at desc nulls last, pi.created_at desc
  limit 1;

  if not found or v_intent.financial_snapshot is null then
    raise exception 'INDEPENDENT_BANK_CREDIT_RECONCILIATION_REQUIRED' using errcode = '23514';
  end if;

  v_snapshot := v_intent.financial_snapshot;
  if v_snapshot->>'freight_gross' is null
     or v_snapshot->>'freight_commission_amount' is null
     or v_snapshot->>'driver_net_amount' is null
     or v_snapshot->>'freight_commission_rate' is null
     or v_snapshot->>'driver_id' is null
     or v_snapshot->>'supplier_id' is null
     or v_snapshot->>'currency' is distinct from 'AOA' then
    raise exception 'INCOMPLETE_FREIGHT_SETTLEMENT_SNAPSHOT' using errcode = '23514';
  end if;

  v_gross_amount := round((v_snapshot->>'freight_gross')::numeric, 2);
  v_commission := round((v_snapshot->>'freight_commission_amount')::numeric, 2);
  v_driver_amount := round((v_snapshot->>'driver_net_amount')::numeric, 2);
  v_currency := v_snapshot->>'currency';

  if (v_snapshot->>'driver_id')::uuid is distinct from v_load.driver_id
     or (v_snapshot->>'supplier_id')::uuid is distinct from v_load.supplier_id
     or round(v_load.driver_offered_price, 2) is distinct from v_gross_amount
     or v_commission + v_driver_amount <> v_gross_amount
     or (v_snapshot->>'freight_commission_rate')::numeric not between 8.00 and 10.00
     or v_commission is distinct from round(
       v_gross_amount * (v_snapshot->>'freight_commission_rate')::numeric / 100, 2
     )
     or v_currency is distinct from 'AOA' then
    raise exception 'FREIGHT_SETTLEMENT_SNAPSHOT_MISMATCH' using errcode = '23514';
  end if;

  insert into public.freight_settlements (
    freight_load_id, driver_id, currency, gross_amount,
    agrilink_commission, driver_amount
  )
  values (
    v_load.id, v_load.driver_id, v_currency,
    v_gross_amount, v_commission, v_driver_amount
  )
  on conflict (freight_load_id) do nothing;
end;
$function$;

revoke all on function public.create_freight_settlement_if_ready(uuid) from public, anon, authenticated;
grant execute on function public.create_freight_settlement_if_ready(uuid) to service_role;

-- Financial release is an explicit, separately authorized command. A logistics
-- receipt event cannot release allocations or create payout intents by itself.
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
  v_reviewer_id uuid;
  v_allocation_count integer;
  v_blocked_count integer;
  v_available_count integer;
  v_total numeric(15,2);
  v_released integer;
  v_supplier_count integer;
  v_driver_count integer;
  v_fee_count integer;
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

  select reviewer_id into v_reviewer_id
  from public.authorized_payment_reconciliations
  where payment_intent_id = v_intent.id;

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
         count(*) filter (where pa.allocation_type = 'seller'),
         count(*) filter (where pa.allocation_type = 'driver'),
         count(*) filter (where pa.allocation_type = 'platform_fee')
  into v_allocation_count, v_total, v_blocked_count, v_available_count,
       v_supplier_count, v_driver_count, v_fee_count
  from public.payment_allocations pa
  where pa.payment_intent_id = v_intent.id
    and pa.metadata->>'freight_load_id' = v_load.id::text;

  if v_allocation_count <> 3
     or v_total <> round(v_intent.amount, 2)
     or v_supplier_count <> 1
     or v_driver_count <> 1
     or v_fee_count <> 1 then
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

create or replace function public.record_marketplace_commissions_after_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_supplier_id uuid;
  v_driver_id uuid;
  v_product_gross numeric(15,2);
  v_freight_gross numeric(15,2);
  v_supplier_fee numeric(15,2);
  v_freight_fee numeric(15,2);
begin
  if new.payment_status is distinct from 'paid' or old.payment_status = 'paid' then
    return new;
  end if;

  select pi.* into v_intent
  from public.payment_intents pi
  where pi.pre_order_id = new.id
    and pi.user_id = new.user_id
    and pi.purpose = 'order_payment'
    and pi.status = 'succeeded'
    and pi.financial_snapshot is not null
  order by pi.completed_at desc nulls last, pi.created_at desc
  limit 1;
  if not found then raise exception 'COMMISSION_SNAPSHOT_REQUIRED' using errcode = '23514'; end if;

  v_snapshot := v_intent.financial_snapshot;
  v_supplier_id := (v_snapshot->>'supplier_id')::uuid;
  v_driver_id := (v_snapshot->>'driver_id')::uuid;
  v_product_gross := (v_snapshot->>'product_gross')::numeric;
  v_freight_gross := (v_snapshot->>'freight_gross')::numeric;
  v_supplier_fee := (v_snapshot->>'supplier_commission_amount')::numeric;
  v_freight_fee := (v_snapshot->>'freight_commission_amount')::numeric;

  if v_supplier_id is null or v_driver_id is null
     or v_product_gross is null or v_freight_gross is null
     or v_supplier_fee is null or v_freight_fee is null
     or v_snapshot->>'supplier_net_amount' is null
     or v_snapshot->>'driver_net_amount' is null
     or v_snapshot->>'supplier_commission_rate' is null
     or v_snapshot->>'freight_commission_rate' is null
     or v_product_gross <= 0 or v_freight_gross <= 0
     or (v_snapshot->>'supplier_commission_rate')::numeric <> 10.00
     or (v_snapshot->>'freight_commission_rate')::numeric not between 8.00 and 10.00
     or v_supplier_fee + (v_snapshot->>'supplier_net_amount')::numeric <> v_product_gross
     or v_freight_fee + (v_snapshot->>'driver_net_amount')::numeric <> v_freight_gross
     or v_supplier_fee is distinct from round(v_product_gross * 10.00 / 100, 2)
     or v_freight_fee is distinct from round(
       v_freight_gross * (v_snapshot->>'freight_commission_rate')::numeric / 100, 2
     ) then
    raise exception 'COMMISSION_SNAPSHOT_DOES_NOT_RECONCILE' using errcode = '23514';
  end if;

  insert into public.commissions (
    transaction_id, payment_intent_id, pre_order_id, user_id,
    amount, percentage, type, commission_role, gross_amount, net_amount, settlement_status
  )
  values
    (null, v_intent.id, new.id, v_supplier_id, v_supplier_fee, 10.00,
      'sale', 'supplier', v_product_gross, v_product_gross - v_supplier_fee, 'pending_payout'),
    (null, v_intent.id, new.id, v_driver_id, v_freight_fee,
      (v_snapshot->>'freight_commission_rate')::numeric,
      'freight', 'driver', v_freight_gross, v_freight_gross - v_freight_fee, 'pending_payout')
  on conflict (pre_order_id, commission_role)
  where pre_order_id is not null and commission_role is not null
  do nothing;
  return new;
end;
$function$;

create or replace function public.prevent_payment_reconciliation_mutation()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  raise exception 'PAYMENT_RECONCILIATION_IS_APPEND_ONLY' using errcode = '23514';
end;
$function$;

drop trigger if exists trg_prevent_payment_reconciliation_mutation
  on public.authorized_payment_reconciliations;
create trigger trg_prevent_payment_reconciliation_mutation
before update or delete on public.authorized_payment_reconciliations
for each row execute function public.prevent_payment_reconciliation_mutation();
revoke all on function public.prevent_payment_reconciliation_mutation() from public, anon, authenticated;

create or replace function public.apply_wallet_payment_webhook(
  p_provider_id text,
  p_provider_event_id text,
  p_event_type text,
  p_body_sha256 text,
  p_provider_reference text,
  p_provider_status text,
  p_amount numeric,
  p_currency char(3)
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_event_id uuid;
  v_existing_body_sha256 text;
  v_existing_outcome text;
  v_intent public.payment_intents%rowtype;
  v_wallet_exists boolean;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;
  if p_provider_id is null or p_provider_id !~ '^[a-z][a-z0-9_-]{1,49}$'
     or p_provider_event_id is null or length(p_provider_event_id) not between 1 and 255
     or p_event_type is null or length(p_event_type) not between 1 and 120
     or p_body_sha256 is null or p_body_sha256 !~ '^[0-9a-f]{64}$'
     or p_provider_reference is null or length(p_provider_reference) not between 1 and 255
     or p_provider_status is null
     or p_provider_status not in ('pending','processing','succeeded','failed','cancelled')
     or p_amount is null or p_amount <= 0
     or p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception 'INVALID_PAYMENT_EVENT' using errcode = '22023';
  end if;

  insert into public.payment_webhook_events(provider_id,provider_event_id,event_type,body_sha256)
  values(p_provider_id,p_provider_event_id,p_event_type,p_body_sha256)
  on conflict(provider_id,provider_event_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select id,body_sha256,outcome
    into v_event_id,v_existing_body_sha256,v_existing_outcome
    from public.payment_webhook_events
    where provider_id=p_provider_id and provider_event_id=p_provider_event_id
    for update;
    if not found then return 'retry'; end if;
    if v_existing_body_sha256 is distinct from p_body_sha256 then
      return 'duplicate_payload_mismatch';
    end if;
    if v_existing_outcome in ('processed','ignored') then return 'duplicate'; end if;
    if v_existing_outcome='rejected' then return 'rejected'; end if;
  end if;

  select * into v_intent
  from public.payment_intents
  where provider_id=p_provider_id and provider_reference=p_provider_reference
  for update;
  if not found then
    update public.payment_webhook_events
    set outcome='received',error_code='payment_not_found',processed_at=null
    where id=v_event_id;
    return 'retry';
  end if;

  update public.payment_webhook_events
  set payment_intent_id=v_intent.id
  where id=v_event_id;

  if v_intent.amount<>p_amount or v_intent.currency<>p_currency then
    update public.payment_webhook_events
    set outcome='rejected',error_code='amount_or_currency_mismatch',processed_at=now()
    where id=v_event_id;
    return 'rejected';
  end if;

  -- Marketplace and P2P payments require their own reconciliation path. Only
  -- wallet intents without a commercial purpose may change a wallet balance here.
  if v_intent.purpose is not null or v_intent.wallet_id is null then
    update public.payment_webhook_events
    set outcome='rejected',error_code='unsupported_payment_purpose',processed_at=now()
    where id=v_event_id;
    return 'rejected';
  end if;

  if v_intent.status in ('succeeded','refunded') then
    update public.payment_webhook_events
    set outcome='ignored',error_code='payment_already_terminal',processed_at=now()
    where id=v_event_id;
    return 'ignored';
  end if;

  if p_provider_status='succeeded' then
    select exists (
      select 1 from public.wallets
      where id=v_intent.wallet_id and user_id=v_intent.user_id
    ) into v_wallet_exists;
    if not v_wallet_exists then
      update public.payment_webhook_events
      set outcome='rejected',error_code='wallet_not_found',processed_at=now()
      where id=v_event_id;
      return 'rejected';
    end if;

    update public.payment_intents
    set status='succeeded',updated_at=now(),completed_at=now()
    where id=v_intent.id;
    insert into public.transactions (
      wallet_id,type,status,amount,description,reference_id,payment_intent_id,completed_at
    ) values (
      v_intent.wallet_id,'deposit','completed',v_intent.amount,
      'Carregamento confirmado pelo provedor de pagamento',v_intent.id,v_intent.id,now()
    );
    update public.wallets
    set available_balance=available_balance+v_intent.amount,
        total_earned=total_earned+v_intent.amount,updated_at=now()
    where id=v_intent.wallet_id;
    update public.payment_webhook_events
    set outcome='processed',processed_at=now()
    where id=v_event_id;
    return 'processed';
  end if;

  if v_intent.status in ('failed','cancelled','expired') then
    update public.payment_webhook_events
    set outcome='ignored',error_code='payment_already_terminal',processed_at=now()
    where id=v_event_id;
    return 'ignored';
  end if;
  if p_provider_status in ('pending','processing') then
    update public.payment_intents
    set status=case when p_provider_status='processing' then 'processing' else status end,
        updated_at=now()
    where id=v_intent.id;
    update public.payment_webhook_events
    set outcome='processed',processed_at=now()
    where id=v_event_id;
    return 'processed';
  end if;
  if p_provider_status in ('failed','cancelled') then
    update public.payment_intents
    set status=p_provider_status,updated_at=now()
    where id=v_intent.id;
    update public.payment_webhook_events
    set outcome='processed',processed_at=now()
    where id=v_event_id;
    return 'processed';
  end if;

  update public.payment_webhook_events
  set outcome='rejected',error_code='unsupported_status',processed_at=now()
  where id=v_event_id;
  return 'rejected';
end;
$function$;

revoke all on function public.admin_list_marketplace_commission_candidates() from public, anon;
revoke all on function public.admin_set_marketplace_freight_commission_rate(uuid,numeric) from public, anon;
revoke all on function public.get_marketplace_checkout_summary(uuid) from public, anon;
revoke all on function public.get_marketplace_payment_recipients(uuid) from public, anon;
revoke all on function public.create_authorized_recipient_payment_intent(uuid,uuid,uuid) from public, anon;
revoke all on function public.submit_authorized_recipient_payment_proof(uuid,text,text) from public, anon;
revoke all on function public.admin_list_pending_manual_payment_reconciliations() from public, anon;
revoke all on function public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamptz,text,text) from public, anon;
revoke all on function public.verify_authorized_recipient_payment(uuid) from public, anon;

grant execute on function public.admin_list_marketplace_commission_candidates() to authenticated;
grant execute on function public.admin_set_marketplace_freight_commission_rate(uuid,numeric) to authenticated;
grant execute on function public.get_marketplace_checkout_summary(uuid) to authenticated;
grant execute on function public.get_marketplace_payment_recipients(uuid) to authenticated;
grant execute on function public.create_authorized_recipient_payment_intent(uuid,uuid,uuid) to authenticated;
grant execute on function public.submit_authorized_recipient_payment_proof(uuid,text,text) to authenticated;
grant execute on function public.admin_list_pending_manual_payment_reconciliations() to authenticated;
grant execute on function public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamptz,text,text) to authenticated;
grant execute on function public.verify_authorized_recipient_payment(uuid) to authenticated;
revoke all on function public.apply_wallet_payment_webhook(text,text,text,text,text,text,numeric,char) from public, anon, authenticated;
grant execute on function public.apply_wallet_payment_webhook(text,text,text,text,text,text,numeric,char) to service_role;

commit;
