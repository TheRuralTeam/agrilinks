-- Durable, private financial receipts and complete P2P history access.
-- This migration is intentionally staged on an isolated feature branch; do not apply to production until validated.

begin;

-- Remove the historical hard cap while preserving the existing RPC contract.
-- Preserve the expanded proof/receipt RPC contract while removing the old hard cap.
create or replace function public.get_my_p2p_operations()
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
set search_path = public, pg_temp
as $$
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
  order by order_row.created_at desc, order_row.id desc;
$$;

revoke all on function public.get_my_p2p_operations() from public, anon;
grant execute on function public.get_my_p2p_operations() to authenticated;

-- Keyset pagination for clients that should not download the entire ledger at once.
create or replace function public.get_my_p2p_operations_page(
  p_limit integer default 50,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
)
returns table (
  id uuid, buyer_id uuid, pre_order_id uuid, beneficiary_id uuid,
  beneficiary_account_id uuid, amount numeric, currency char(3),
  payment_channel text, status text, transfer_reference text,
  expires_at timestamptz, created_at timestamptz, actor_role text
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'P2P_HISTORY_FORBIDDEN' using errcode='42501'; end if;
  if (p_before_created_at is null) <> (p_before_id is null) then
    raise exception 'P2P_HISTORY_CURSOR_INVALID' using errcode='22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'P2P_PAGE_LIMIT_INVALID' using errcode='22023';
  end if;
  return query
  select o.id,o.buyer_id,o.pre_order_id,o.beneficiary_id,o.beneficiary_account_id,
    o.amount,o.currency,o.payment_channel,o.status,o.transfer_reference,o.expires_at,o.created_at,
    case
      when o.buyer_id=auth.uid() then 'buyer'
      when exists(select 1 from public.p2p_beneficiaries b where b.id=o.beneficiary_id and b.user_id=auth.uid()) then 'p2p_beneficiary'
      when exists(select 1 from public.pre_orders po join public.products p on p.id=po.product_id where po.id=o.pre_order_id and p.user_id=auth.uid()) then 'seller'
      else 'admin'
    end
  from public.p2p_orders o
  where public.p2p_actor_can_view_order(o.id,auth.uid())
    and (p_before_created_at is null or (o.created_at,o.id)<(p_before_created_at,p_before_id))
  order by o.created_at desc,o.id desc
  limit p_limit;
end;
$$;

revoke all on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) from public,anon;
grant execute on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) to authenticated;

-- Receipt v2 adds the exact beneficiary account snapshot used by the P2P operation.
create or replace function public.get_p2p_transaction_receipt_v2(p_p2p_order_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_order public.p2p_orders%rowtype;
  v_trace public.p2p_fund_traces%rowtype;
  v_receipt jsonb;
  v_is_buyer boolean;
  v_is_beneficiary boolean;
  v_is_admin boolean;
begin
  if v_user_id is null or not public.p2p_actor_can_view_order(p_p2p_order_id,v_user_id) then
    raise exception 'P2P_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;
  select * into v_order from public.p2p_orders where id=p_p2p_order_id;
  if not found then raise exception 'P2P_ORDER_NOT_FOUND' using errcode='P0002'; end if;
  v_is_buyer := v_order.buyer_id=v_user_id;
  v_is_beneficiary := exists(select 1 from public.p2p_beneficiaries b where b.id=v_order.beneficiary_id and b.user_id=v_user_id);
  v_is_admin := public.is_root_admin(v_user_id) or public.has_role(v_user_id,'admin'::public.app_role);
  v_receipt := public.get_p2p_transaction_receipt(p_p2p_order_id);
  -- Use the immutable destination snapshot captured when the payment was submitted;
  -- never reconstruct a historical receipt from a beneficiary account that may have changed.
  select * into v_trace from public.p2p_fund_traces where p2p_order_id=v_order.id;
  v_receipt := jsonb_set(v_receipt,'{beneficiary_account}',
    case when v_trace.p2p_order_id is null then 'null'::jsonb else jsonb_build_object(
      'channel',v_order.payment_channel,
      'account_holder',v_trace.destination_holder_snapshot,
      'currency',v_trace.destination_currency,
      'account_identifier',case when v_is_buyer or v_is_beneficiary or v_is_admin
        then v_trace.destination_account_identifier_snapshot else
        case when length(v_trace.destination_account_identifier_snapshot)>4
          then repeat('•',greatest(length(v_trace.destination_account_identifier_snapshot)-4,4))||right(v_trace.destination_account_identifier_snapshot,4)
          else v_trace.destination_account_identifier_snapshot end end,
      'account_last4',v_trace.destination_account_last4_snapshot
    ) end,true);
  return v_receipt;
end;
$$;

revoke all on function public.get_p2p_transaction_receipt_v2(uuid) from public,anon;
grant execute on function public.get_p2p_transaction_receipt_v2(uuid) to authenticated;

-- Separate, typed receipts for bank credit reconciliation and each supplier/driver payout.
create or replace function public.get_payment_reconciliation_receipt(p_payment_intent_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid:=auth.uid(); v_result jsonb; v_row record;
begin
  if v_uid is null then raise exception 'PAYMENT_RECEIPT_FORBIDDEN' using errcode='42501'; end if;
  select r.id,r.payment_intent_id,r.buyer_id,r.reviewer_id,r.buyer_transfer_reference,
    r.bank_credit_reference,r.credited_amount,r.currency,r.recipient_id,r.credited_at,
    r.evidence_reference,r.reviewer_note,r.reconciled_at,pi.status,pi.purpose,pi.pre_order_id,pi.provider_payload->'recipient_snapshot' as recipient_snapshot
  into v_row
  from public.authorized_payment_reconciliations r
  join public.payment_intents pi on pi.id=r.payment_intent_id
  where r.payment_intent_id=p_payment_intent_id
  order by r.reconciled_at desc limit 1;
  if not found then raise exception 'PAYMENT_RECONCILIATION_NOT_FOUND' using errcode='P0002'; end if;
  if v_uid<>v_row.buyer_id and v_uid<>v_row.reviewer_id
    and not (public.is_root_admin(v_uid) or public.has_role(v_uid,'admin'::public.app_role)) then
    raise exception 'PAYMENT_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;
  v_result:=jsonb_build_object('receipt_type','payment_reconciliation','reconciliation_id',v_row.id,
    'payment_intent_id',v_row.payment_intent_id,'buyer_id',v_row.buyer_id,'reviewer_id',v_row.reviewer_id,
    'buyer_transfer_reference',v_row.buyer_transfer_reference,'bank_credit_reference',v_row.bank_credit_reference,
    'amount',v_row.credited_amount,'currency',v_row.currency,'recipient_id',v_row.recipient_id,
    'credited_at',v_row.credited_at,'evidence_reference',v_row.evidence_reference,
    'reviewer_note',v_row.reviewer_note,'reconciled_at',v_row.reconciled_at,
    'payment_status',v_row.status,'purpose',v_row.purpose,'pre_order_id',v_row.pre_order_id,
    'recipient_snapshot',coalesce(v_row.recipient_snapshot,'{}'::jsonb));
  return v_result;
end;
$$;

create or replace function public.get_my_payment_reconciliation_receipts()
returns table (
  reconciliation_id uuid,
  payment_intent_id uuid,
  credited_amount numeric,
  currency char(3),
  bank_credit_reference text,
  reconciled_at timestamptz
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'PAYMENT_RECEIPT_FORBIDDEN' using errcode='42501'; end if;
  return query
  select r.id,r.payment_intent_id,r.credited_amount,r.currency,r.bank_credit_reference,r.reconciled_at
  from public.authorized_payment_reconciliations r
  where r.buyer_id=auth.uid() or r.reviewer_id=auth.uid()
    or public.is_root_admin(auth.uid()) or public.has_role(auth.uid(),'admin'::public.app_role)
  order by r.reconciled_at desc,r.id desc;
end;
$$;

create or replace function public.get_marketplace_payout_receipt(p_payout_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid:=auth.uid(); v_row record;
begin
  if v_uid is null then raise exception 'PAYOUT_RECEIPT_FORBIDDEN' using errcode='42501'; end if;
  select mp.id,mp.recipient_user_id,mp.payout_type,mp.amount,mp.currency,mp.status,
    mp.payout_reference,mp.provider_reference,mp.paid_at,mp.paid_by,mp.proof_url,
    mp.created_at,mp.updated_at,mp.payment_allocation_id,pa.payment_intent_id,pa.allocation_type,
    b.channel,b.account_holder,b.masked_account_label,b.currency as beneficiary_currency
  into v_row
  from public.marketplace_payouts mp
  join public.payment_allocations pa on pa.id=mp.payment_allocation_id
  left join public.marketplace_payout_beneficiaries b on b.id=mp.beneficiary_id
  where mp.id=p_payout_id;
  if not found then raise exception 'PAYOUT_NOT_FOUND' using errcode='P0002'; end if;
  if v_uid<>v_row.recipient_user_id
    and not (public.is_root_admin(v_uid) or public.has_role(v_uid,'admin'::public.app_role)) then
    raise exception 'PAYOUT_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;
  if v_row.status<>'paid' then raise exception 'PAYOUT_NOT_PAID' using errcode='23514'; end if;
  return jsonb_build_object('receipt_type','marketplace_payout','payout_id',v_row.id,
    'recipient_user_id',v_row.recipient_user_id,'payout_type',v_row.payout_type,
    'amount',v_row.amount,'currency',v_row.currency,'status',v_row.status,
    'payout_reference',v_row.payout_reference,'provider_reference',v_row.provider_reference,
    'paid_at',v_row.paid_at,'paid_by',v_row.paid_by,'proof_url',v_row.proof_url,
    'created_at',v_row.created_at,'payment_allocation_id',v_row.payment_allocation_id,
    'payment_intent_id',v_row.payment_intent_id,
    'beneficiary_account',jsonb_build_object(
      'channel',v_row.channel,'account_holder',v_row.account_holder,
      'masked_account_label',v_row.masked_account_label,'currency',v_row.beneficiary_currency
    ));
end;
$$;

revoke all on function public.get_payment_reconciliation_receipt(uuid) from public,anon;
revoke all on function public.get_marketplace_payout_receipt(uuid) from public,anon;
revoke all on function public.get_my_payment_reconciliation_receipts() from public,anon;
grant execute on function public.get_payment_reconciliation_receipt(uuid) to authenticated;
grant execute on function public.get_marketplace_payout_receipt(uuid) to authenticated;
grant execute on function public.get_my_payment_reconciliation_receipts() to authenticated;

-- Permanent archive metadata; the PDF itself is stored in a private Storage bucket.
create table if not exists public.financial_receipt_archives (
  id uuid primary key default gen_random_uuid(),
  receipt_type text not null check (receipt_type in ('p2p','payment_reconciliation','marketplace_payout')),
  entity_id uuid not null,
  owner_id uuid not null references public.users(id) on delete restrict,
  storage_path text not null unique,
  sha256 text not null check (sha256 ~ '^[A-Fa-f0-9]{64}$'),
  mime_type text not null default 'application/pdf' check (mime_type='application/pdf'),
  created_at timestamptz not null default now(),
  unique(receipt_type,entity_id,owner_id,sha256)
);

create index if not exists idx_financial_receipt_archives_owner_created
  on public.financial_receipt_archives(owner_id,created_at desc);

create or replace function public.can_view_financial_receipt(p_type text,p_entity_id uuid,p_uid uuid)
returns boolean language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  -- This helper is callable by authenticated clients through RLS; do not allow
  -- probing another user's access by supplying an arbitrary p_uid.
  if p_uid is null or p_uid is distinct from auth.uid() then return false; end if;
  if public.is_root_admin(p_uid) or public.has_role(p_uid,'admin'::public.app_role) then return true; end if;
  if p_type='p2p' then return public.p2p_actor_can_view_order(p_entity_id,p_uid); end if;
  if p_type='payment_reconciliation' then
    return exists(select 1 from public.authorized_payment_reconciliations r
      where r.id=p_entity_id and (r.buyer_id=p_uid or r.reviewer_id=p_uid));
  end if;
  if p_type='marketplace_payout' then
    return exists(select 1 from public.marketplace_payouts p where p.id=p_entity_id and p.recipient_user_id=p_uid and p.status='paid');
  end if;
  return false;
end;
$$;

alter table public.financial_receipt_archives enable row level security;
revoke all on public.financial_receipt_archives from anon,authenticated;
grant select on public.financial_receipt_archives to authenticated;
drop policy if exists "financial receipt archives participant read" on public.financial_receipt_archives;
create policy "financial receipt archives participant read"
on public.financial_receipt_archives for select to authenticated
using (public.can_view_financial_receipt(receipt_type,entity_id,auth.uid()));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('financial-receipts','financial-receipts',false,10485760,array['application/pdf'])
on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=array['application/pdf'];

drop policy if exists "financial receipts participant read" on storage.objects;
create policy "financial receipts participant read"
on storage.objects for select to authenticated
using (
  bucket_id='financial-receipts'
  and exists(select 1 from public.financial_receipt_archives a
    where a.storage_path=name
      and public.can_view_financial_receipt(a.receipt_type,a.entity_id,auth.uid()))
);

drop policy if exists "financial receipts owner upload" on storage.objects;
create policy "financial receipts owner upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='financial-receipts'
  and (storage.foldername(name))[1]=auth.uid()::text
);

create or replace function public.archive_financial_receipt(
  p_receipt_type text,p_entity_id uuid,p_storage_path text,p_sha256 text
)
returns uuid language plpgsql security definer
set search_path = public, storage, pg_temp
as $$
declare v_uid uuid:=auth.uid(); v_id uuid;
begin
  if v_uid is null or p_receipt_type not in ('p2p','payment_reconciliation','marketplace_payout')
    or not public.can_view_financial_receipt(p_receipt_type,p_entity_id,v_uid) then
    raise exception 'RECEIPT_ARCHIVE_FORBIDDEN' using errcode='42501';
  end if;
  if p_storage_path is null or p_storage_path not like v_uid::text||'/%'
    or p_storage_path not like '%'||p_entity_id::text||'/%'
    or coalesce(p_sha256,'') !~ '^[A-Fa-f0-9]{64}$' then
    raise exception 'RECEIPT_ARCHIVE_METADATA_INVALID' using errcode='22023';
  end if;
  if not exists(select 1 from storage.objects where bucket_id='financial-receipts' and name=p_storage_path) then
    raise exception 'RECEIPT_ARCHIVE_FILE_NOT_FOUND' using errcode='23514';
  end if;
  insert into public.financial_receipt_archives(receipt_type,entity_id,owner_id,storage_path,sha256)
  values(p_receipt_type,p_entity_id,v_uid,p_storage_path,upper(p_sha256))
  on conflict(receipt_type,entity_id,owner_id,sha256) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.financial_receipt_archives
    where receipt_type=p_receipt_type and entity_id=p_entity_id
      and owner_id=v_uid and sha256=upper(p_sha256);
  end if;
  return v_id;
end;
$$;

revoke all on function public.archive_financial_receipt(text,uuid,text,text) from public,anon;
grant execute on function public.archive_financial_receipt(text,uuid,text,text) to authenticated;
revoke all on function public.can_view_financial_receipt(text,uuid,uuid) from public,anon;
grant execute on function public.can_view_financial_receipt(text,uuid,uuid) to authenticated;

commit;
