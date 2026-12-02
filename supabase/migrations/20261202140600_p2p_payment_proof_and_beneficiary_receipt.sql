begin;

alter table public.p2p_orders
  add column if not exists buyer_payment_proof_path text,
  add column if not exists buyer_payment_proof_uploaded_at timestamptz,
  add column if not exists beneficiary_receipt_confirmed_by uuid
    references auth.users(id) on delete restrict,
  add column if not exists beneficiary_receipt_confirmed_at timestamptz;

alter table public.p2p_orders
  drop constraint if exists p2p_orders_buyer_payment_proof_path_check,
  add constraint p2p_orders_buyer_payment_proof_path_check
    check (
      (buyer_payment_proof_path is null and buyer_payment_proof_uploaded_at is null)
      or (
        buyer_payment_proof_path like id::text || '/' || buyer_id::text || '/%'
        and buyer_payment_proof_uploaded_at is not null
      )
    ),
  drop constraint if exists p2p_orders_beneficiary_receipt_confirmation_check,
  add constraint p2p_orders_beneficiary_receipt_confirmation_check
    check (
      (beneficiary_receipt_confirmed_by is null and beneficiary_receipt_confirmed_at is null)
      or (beneficiary_receipt_confirmed_by is not null and beneficiary_receipt_confirmed_at is not null)
    );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'p2p-payment-proofs',
  'p2p-payment-proofs',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[];

drop policy if exists "P2P buyers upload payment proofs" on storage.objects;
create policy "P2P buyers upload payment proofs"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'p2p-payment-proofs'
  and (storage.foldername(name))[2] = auth.uid()::text
  and lower(coalesce(metadata->>'mimetype', '')) in (
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
  )
  and exists (
    select 1
    from public.p2p_orders order_row
    where order_row.id::text = (storage.foldername(name))[1]
      and order_row.buyer_id = auth.uid()
      and order_row.status = 'payment_pending'
      and order_row.buyer_payment_proof_path is null
      and order_row.expires_at > now()
  )
);

drop policy if exists "P2P participants read submitted payment proofs" on storage.objects;
create policy "P2P participants read submitted payment proofs"
on storage.objects for select to authenticated
using (
  bucket_id = 'p2p-payment-proofs'
  and exists (
    select 1
    from public.p2p_orders order_row
    where order_row.id::text = (storage.foldername(name))[1]
      and order_row.buyer_payment_proof_path = storage.objects.name
      and (
        order_row.buyer_id = auth.uid()
        or exists (
          select 1
          from public.p2p_beneficiaries beneficiary
          where beneficiary.id = order_row.beneficiary_id
            and beneficiary.user_id = auth.uid()
        )
        or public.is_root_admin(auth.uid())
        or public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
      )
  )
);

drop policy if exists "P2P buyers remove unsubmitted payment proofs" on storage.objects;
create policy "P2P buyers remove unsubmitted payment proofs"
on storage.objects for delete to authenticated
using (
  bucket_id = 'p2p-payment-proofs'
  and (storage.foldername(name))[2] = auth.uid()::text
  and exists (
    select 1
    from public.p2p_orders order_row
    where order_row.id::text = (storage.foldername(name))[1]
      and order_row.buyer_id = auth.uid()
      and order_row.status = 'payment_pending'
      and order_row.buyer_payment_proof_path is null
  )
);

create or replace function public.submit_p2p_payment_trace_with_proof(
  p_p2p_order_id uuid,
  p_transfer_reference text,
  p_source_bank_name text,
  p_source_account_last4 text,
  p_source_holder_declared text,
  p_source_transfer_at timestamptz,
  p_proof_path text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.p2p_orders%rowtype;
  v_account public.p2p_beneficiary_accounts%rowtype;
  v_intent public.payment_intents%rowtype;
  v_trace_id uuid;
  v_updated integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if nullif(btrim(p_transfer_reference), '') is null
    or length(btrim(p_transfer_reference)) > 160
    or nullif(btrim(p_source_bank_name), '') is null
    or length(btrim(p_source_bank_name)) > 100
    or p_source_account_last4 is null
    or p_source_account_last4 !~ '^[A-Za-z0-9]{4}$'
    or nullif(btrim(p_source_holder_declared), '') is null
    or length(btrim(p_source_holder_declared)) > 160
    or p_source_transfer_at is null
    or p_source_transfer_at > now() + interval '5 minutes'
    or nullif(btrim(p_proof_path), '') is null
    or (p_note is not null and length(p_note) > 500) then
    raise exception 'P2P_SOURCE_TRACE_AND_PAYMENT_PROOF_REQUIRED';
  end if;

  select * into v_order
  from public.p2p_orders order_row
  where order_row.id = p_p2p_order_id
    and order_row.buyer_id = auth.uid()
    and order_row.status = 'payment_pending'
    and order_row.payment_channel = 'bank_transfer'
    and order_row.currency = 'AOA'
  for update;
  if not found then raise exception 'P2P_ORDER_NOT_READY_FOR_TRANSFER_REPORT'; end if;
  if v_order.expires_at <= now() then raise exception 'P2P_ORDER_EXPIRED'; end if;
  if p_source_transfer_at < v_order.created_at then
    raise exception 'P2P_SOURCE_TRANSFER_DATE_MISMATCH';
  end if;
  if v_order.beneficiary_id is null
    or v_order.beneficiary_account_id is null
    or v_order.payment_intent_id is null then
    raise exception 'P2P_DESTINATION_NOT_ASSIGNED';
  end if;
  if v_order.destination_match_confirmed_by is distinct from auth.uid()
    or v_order.destination_match_confirmed_at is null then
    raise exception 'P2P_DESTINATION_MATCH_CONFIRMATION_REQUIRED';
  end if;
  if p_proof_path !~ (
    '^' || v_order.id::text || '/' || auth.uid()::text || '/[^/]+\.(pdf|jpg|jpeg|png|webp)$'
  ) then
    raise exception 'P2P_PAYMENT_PROOF_PATH_INVALID';
  end if;
  if not exists (
    select 1
    from storage.objects object_row
    where object_row.bucket_id = 'p2p-payment-proofs'
      and object_row.name = p_proof_path
      and lower(coalesce(object_row.metadata->>'mimetype', '')) in (
        'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
      )
  ) then
    raise exception 'P2P_PAYMENT_PROOF_UPLOAD_REQUIRED';
  end if;

  select * into v_account
  from public.p2p_beneficiary_accounts account
  where account.id = v_order.beneficiary_account_id
    and account.beneficiary_id = v_order.beneficiary_id
    and account.channel = 'bank_transfer'
    and account.currency = 'AOA'
    and account.active is true
    and account.verified_at is not null
  for share;
  if not found then raise exception 'P2P_DESTINATION_NOT_VERIFIED'; end if;

  select * into v_intent
  from public.payment_intents intent
  where intent.id = v_order.payment_intent_id
    and intent.user_id = auth.uid()
    and intent.pre_order_id = v_order.pre_order_id
    and intent.purpose = 'p2p_payment'
    and intent.amount = v_order.amount
    and intent.currency = v_order.currency
    and intent.status = 'created'
  for update;
  if not found then raise exception 'P2P_PAYMENT_INTENT_NOT_READY'; end if;

  insert into public.p2p_fund_traces (
    p2p_order_id, payment_intent_id, buyer_id, beneficiary_id,
    beneficiary_account_id, source_bank_name, source_account_last4,
    source_holder_declared, source_transfer_reference, source_transfer_at,
    source_verification_status, destination_account_identifier_snapshot,
    destination_account_last4_snapshot, destination_holder_snapshot,
    destination_currency, destination_account_verified_at
  ) values (
    v_order.id, v_intent.id, v_order.buyer_id, v_order.beneficiary_id,
    v_account.id, btrim(p_source_bank_name), upper(btrim(p_source_account_last4)),
    btrim(p_source_holder_declared), btrim(p_transfer_reference),
    p_source_transfer_at, 'declared', v_account.account_identifier,
    right(regexp_replace(v_account.account_identifier, '[^A-Za-z0-9]', '', 'g'), 4),
    v_account.account_holder, v_account.currency, v_account.verified_at
  )
  returning p2p_order_id into v_trace_id;

  update public.payment_intents
  set status = 'processing',
    provider_reference = btrim(p_transfer_reference),
    provider_payload = coalesce(provider_payload, '{}'::jsonb)
      || jsonb_build_object('transfer_reference_submitted', true),
    updated_at = now()
  where id = v_intent.id and status = 'created';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_PAYMENT_INTENT_UPDATE_FAILED'; end if;

  update public.payment_attempts
  set status = 'processing', provider_reference = btrim(p_transfer_reference),
    updated_at = now()
  where payment_intent_id = v_intent.id and attempt_number = 1
    and status = 'created';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_PAYMENT_ATTEMPT_UPDATE_FAILED'; end if;

  update public.p2p_orders
  set status = 'payment_submitted',
    transfer_reference = btrim(p_transfer_reference),
    payer_note = nullif(btrim(p_note), ''),
    buyer_payment_proof_path = p_proof_path,
    buyer_payment_proof_uploaded_at = now(),
    submitted_at = now(),
    updated_at = now()
  where id = v_order.id and status = 'payment_pending';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_ORDER_UPDATE_FAILED'; end if;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    v_order.id, 'p2p.payment.proof_submitted',
    'payment_pending', 'payment_submitted', auth.uid(),
    jsonb_build_object(
      'trace_id', v_trace_id,
      'proof_path', p_proof_path,
      'source_verification_status', 'declared',
      'destination_account_id', v_account.id
    )
  );
  insert into public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  values (
    v_order.beneficiary_id, auth.uid(), 'p2p.payment.proof_submitted',
    jsonb_build_object('p2p_order_id', v_order.id, 'trace_id', v_trace_id)
  );
  return v_order.id;
end;
$function$;

revoke all on function public.submit_p2p_payment_trace(
  uuid, text, text, text, text, timestamptz, text
) from public, anon, authenticated;
revoke all on function public.submit_p2p_payment_trace_with_proof(
  uuid, text, text, text, text, timestamptz, text, text
) from public, anon;
grant execute on function public.submit_p2p_payment_trace_with_proof(
  uuid, text, text, text, text, timestamptz, text, text
) to authenticated;

create or replace function public.confirm_p2p_payment_received(
  p_p2p_order_id uuid,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.p2p_orders%rowtype;
  v_updated integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'P2P_RECEIPT_NOTE_TOO_LONG';
  end if;

  select * into v_order
  from public.p2p_orders order_row
  where order_row.id = p_p2p_order_id
    and order_row.status = 'payment_submitted'
    and order_row.buyer_payment_proof_path is not null
    and order_row.buyer_payment_proof_uploaded_at is not null
    and exists (
      select 1 from public.p2p_beneficiaries beneficiary
      where beneficiary.id = order_row.beneficiary_id
        and beneficiary.user_id = auth.uid()
    )
  for update;
  if not found then raise exception 'P2P_ORDER_NOT_READY_FOR_BENEFICIARY_CONFIRMATION'; end if;

  update public.p2p_orders
  set status = 'under_review',
    beneficiary_note = nullif(btrim(p_note), ''),
    beneficiary_receipt_confirmed_by = auth.uid(),
    beneficiary_receipt_confirmed_at = now(),
    updated_at = now()
  where id = v_order.id and status = 'payment_submitted';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_BENEFICIARY_CONFIRMATION_FAILED'; end if;

  update public.payment_intents
  set status = 'processing',
    provider_payload = coalesce(provider_payload, '{}'::jsonb)
      || jsonb_build_object('beneficiary_confirmed', true),
    updated_at = now()
  where id = v_order.payment_intent_id
    and user_id = v_order.buyer_id
    and pre_order_id = v_order.pre_order_id
    and purpose = 'p2p_payment'
    and amount = v_order.amount
    and currency = v_order.currency
    and status = 'processing';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_PAYMENT_INTENT_NOT_READY'; end if;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    v_order.id, 'p2p.payment.beneficiary_receipt_confirmed',
    'payment_submitted', 'under_review', auth.uid(),
    jsonb_build_object(
      'proof_uploaded', true,
      'requires_independent_bank_reconciliation', true,
      'purchase_released', false
    )
  );
  return v_order.id;
end;
$function$;

drop function if exists public.get_my_p2p_operations();
create function public.get_my_p2p_operations()
returns table (
  id uuid,
  buyer_id uuid,
  pre_order_id uuid,
  beneficiary_id uuid,
  beneficiary_account_id uuid,
  amount numeric,
  currency char(3),
  payment_channel text,
  status text,
  transfer_reference text,
  expires_at timestamptz,
  created_at timestamptz,
  actor_role text,
  buyer_payment_proof_path text,
  buyer_payment_proof_uploaded_at timestamptz,
  beneficiary_receipt_confirmed_by uuid,
  beneficiary_receipt_confirmed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    order_row.id,
    order_row.buyer_id,
    order_row.pre_order_id,
    order_row.beneficiary_id,
    order_row.beneficiary_account_id,
    order_row.amount,
    order_row.currency,
    order_row.payment_channel,
    order_row.status,
    order_row.transfer_reference,
    order_row.expires_at,
    order_row.created_at,
    case
      when order_row.buyer_id = (select auth.uid()) then 'buyer'
      when exists (
        select 1 from public.p2p_beneficiaries beneficiary
        where beneficiary.id = order_row.beneficiary_id
          and beneficiary.user_id = (select auth.uid())
      ) then 'p2p_beneficiary'
      when exists (
        select 1
        from public.pre_orders pre_order
        join public.products product on product.id = pre_order.product_id
        where pre_order.id = order_row.pre_order_id
          and product.user_id = (select auth.uid())
      ) then 'seller'
      else 'admin'
    end,
    case
      when order_row.buyer_id = (select auth.uid())
        or exists (
          select 1 from public.p2p_beneficiaries beneficiary
          where beneficiary.id = order_row.beneficiary_id
            and beneficiary.user_id = (select auth.uid())
        )
        or public.is_root_admin((select auth.uid()))
        or public.has_admin_permission((select auth.uid()), 'manage_payments'::public.admin_permission)
      then order_row.buyer_payment_proof_path
      else null
    end,
    order_row.buyer_payment_proof_uploaded_at,
    order_row.beneficiary_receipt_confirmed_by,
    order_row.beneficiary_receipt_confirmed_at
  from public.p2p_orders order_row
  where public.p2p_actor_can_view_order(order_row.id, (select auth.uid()))
  order by order_row.created_at desc
  limit 100;
$function$;

revoke all on function public.confirm_p2p_payment_received(uuid, text)
  from public, anon;
grant execute on function public.confirm_p2p_payment_received(uuid, text)
  to authenticated;
revoke all on function public.get_my_p2p_operations() from public, anon;
grant execute on function public.get_my_p2p_operations() to authenticated;
revoke all on function public.confirm_p2p_payment_received(uuid, text)
  from public, anon;
grant execute on function public.confirm_p2p_payment_received(uuid, text)
  to authenticated;

commit;
