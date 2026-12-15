-- Private, relationship-scoped financial receipt archive and immutable P2P account snapshot.
begin;

alter table public.p2p_orders
  add column if not exists beneficiary_account_snapshot jsonb;

create or replace function public.capture_p2p_beneficiary_account_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.p2p_beneficiary_accounts%rowtype;
  v_last4 text;
begin
  if tg_op = 'INSERT' then
    if new.beneficiary_account_id is not null then
      select * into v_account
      from public.p2p_beneficiary_accounts a
      where a.id = new.beneficiary_account_id
        and a.beneficiary_id = new.beneficiary_id
      for share;
      if not found then
        raise exception 'P2P_BENEFICIARY_ACCOUNT_MISMATCH' using errcode = '23514';
      end if;
      v_last4 := right(regexp_replace(coalesce(v_account.account_identifier,''), '[^A-Za-z0-9]', '', 'g'), 4);
      new.beneficiary_account_snapshot := jsonb_build_object(
        'channel', v_account.channel,
        'account_holder', v_account.account_holder,
        'account_identifier', case when v_last4 <> '' then '••••' || v_last4 else null end,
        'account_last4', nullif(v_last4,''),
        'currency', v_account.currency::text,
        'captured_at', now()
      );
    end if;
    return new;
  end if;

  if new.beneficiary_account_id is distinct from old.beneficiary_account_id
     or new.beneficiary_account_snapshot is distinct from old.beneficiary_account_snapshot then
    raise exception 'P2P_BENEFICIARY_ACCOUNT_SNAPSHOT_IMMUTABLE' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.capture_p2p_beneficiary_account_snapshot() from public, anon, authenticated;
drop trigger if exists capture_p2p_beneficiary_account_snapshot on public.p2p_orders;
create trigger capture_p2p_beneficiary_account_snapshot
before insert or update on public.p2p_orders
for each row execute function public.capture_p2p_beneficiary_account_snapshot();

create table if not exists public.financial_receipt_archives (
  id uuid primary key default gen_random_uuid(),
  receipt_type text not null check (receipt_type in ('p2p','payment_reconciliation','marketplace_payout')),
  entity_id uuid not null,
  storage_path text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists idx_financial_receipt_archives_entity
  on public.financial_receipt_archives(receipt_type,entity_id,created_at desc);

alter table public.financial_receipt_archives enable row level security;
revoke all on public.financial_receipt_archives from public,anon,authenticated;
grant select on public.financial_receipt_archives to authenticated;

create or replace function public.can_access_financial_receipt(
  p_receipt_type text,
  p_entity_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user_id is null or p_user_id is distinct from auth.uid() or p_entity_id is null then
    return false;
  end if;

  if public.is_agrilink_admin() or public.can_view_agri_finance() then
    return true;
  end if;

  if p_receipt_type = 'p2p' then
    return public.p2p_actor_can_view_order(p_entity_id,p_user_id);
  elsif p_receipt_type = 'payment_reconciliation' then
    return exists (
      select 1
      from public.authorized_payment_reconciliations r
      join public.payment_intents pi on pi.id = r.payment_intent_id
      left join public.pre_orders po on po.id = pi.pre_order_id
      left join public.products pr on pr.id = po.product_id
      where r.id = p_entity_id
        and (r.buyer_id = p_user_id or r.reviewer_id = p_user_id or pr.user_id = p_user_id)
    );
  elsif p_receipt_type = 'marketplace_payout' then
    return exists (
      select 1 from public.marketplace_payouts p
      where p.id = p_entity_id
        and (p.recipient_user_id = p_user_id or p.paid_by = p_user_id)
    );
  end if;
  return false;
end;
$$;
revoke all on function public.can_access_financial_receipt(text,uuid,uuid) from public,anon;
grant execute on function public.can_access_financial_receipt(text,uuid,uuid) to authenticated;

drop policy if exists "Users read related financial receipt archives" on public.financial_receipt_archives;
create policy "Users read related financial receipt archives"
on public.financial_receipt_archives for select to authenticated
using (public.can_access_financial_receipt(receipt_type,entity_id,(select auth.uid())));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('financial-receipts','financial-receipts',false,10485760,array['application/pdf'])
on conflict(id) do update
set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Related users upload financial receipts" on storage.objects;
drop policy if exists "Related users read archived financial receipts" on storage.objects;
drop policy if exists "Owners remove unarchived financial receipts" on storage.objects;
create policy "Related users upload financial receipts"
on storage.objects for insert to authenticated
with check (
  bucket_id='financial-receipts'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and (storage.foldername(name))[2] in ('p2p','payment_reconciliation','marketplace_payout')
  and (storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  and name ~* '^[0-9a-f-]{36}/(p2p|payment_reconciliation|marketplace_payout)/[0-9a-f-]{36}/[^/]+\.pdf$'
  and public.can_access_financial_receipt(
    (storage.foldername(name))[2],
    ((storage.foldername(name))[3])::uuid,
    (select auth.uid())
  )
);
create policy "Related users read archived financial receipts"
on storage.objects for select to authenticated
using (
  bucket_id='financial-receipts'
  and exists (
    select 1 from public.financial_receipt_archives a
    where a.storage_path=storage.objects.name
      and public.can_access_financial_receipt(a.receipt_type,a.entity_id,(select auth.uid()))
  )
);
create policy "Owners remove unarchived financial receipts"
on storage.objects for delete to authenticated
using (
  bucket_id='financial-receipts'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and not exists (
    select 1 from public.financial_receipt_archives a
    where a.storage_path=storage.objects.name
  )
);

create or replace function public.archive_financial_receipt(
  p_receipt_type text,
  p_entity_id uuid,
  p_storage_path text,
  p_sha256 text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  if p_receipt_type is null
    or p_receipt_type not in ('p2p','payment_reconciliation','marketplace_payout')
    or p_entity_id is null
    or p_sha256 is null
    or p_sha256 !~ '^[0-9a-fA-F]{64}    or p_storage_path is null
    or p_storage_path !~ ('^' || v_user::text || '/' || p_receipt_type || '/' || p_entity_id::text || '/[^/]+\.pdf$') then
    raise exception 'INVALID_FINANCIAL_RECEIPT_ARCHIVE' using errcode='22023';
  end if;
  if not public.can_access_financial_receipt(p_receipt_type,p_entity_id,v_user) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id='financial-receipts' and o.name=p_storage_path
  ) then
    raise exception 'FINANCIAL_RECEIPT_OBJECT_NOT_FOUND' using errcode='P0002';
  end if;

  insert into public.financial_receipt_archives(receipt_type,entity_id,storage_path,sha256,created_by)
  values(p_receipt_type,p_entity_id,p_storage_path,lower(p_sha256),v_user)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.archive_financial_receipt(text,uuid,text,text) from public,anon;
grant execute on function public.archive_financial_receipt(text,uuid,text,text) to authenticated;

create or replace function public.get_my_p2p_operations_page(
  p_limit integer default 50,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
)
returns table(
  id uuid,buyer_id uuid,pre_order_id uuid,beneficiary_id uuid,beneficiary_account_id uuid,
  amount numeric,currency character,payment_channel text,status text,transfer_reference text,
  expires_at timestamptz,created_at timestamptz,actor_role text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id,o.buyer_id,o.pre_order_id,o.beneficiary_id,o.beneficiary_account_id,
    o.amount,o.currency,o.payment_channel,o.status,o.transfer_reference,o.expires_at,o.created_at,
    case
      when o.buyer_id=(select auth.uid()) then 'buyer'
      when exists(select 1 from public.p2p_beneficiaries b where b.id=o.beneficiary_id and b.user_id=(select auth.uid())) then 'p2p_beneficiary'
      when exists(select 1 from public.pre_orders po join public.products p on p.id=po.product_id where po.id=o.pre_order_id and p.user_id=(select auth.uid())) then 'seller'
      else 'admin'
    end
  from public.p2p_orders o
  where (select auth.uid()) is not null
    and public.p2p_actor_can_view_order(o.id,(select auth.uid()))
    and (
      p_before_created_at is null
      or o.created_at < p_before_created_at
      or (o.created_at = p_before_created_at and o.id < p_before_id)
    )
  order by o.created_at desc,o.id desc
  limit greatest(1,least(coalesce(p_limit,50),100));
$$;
revoke all on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) from public,anon;
grant execute on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) to authenticated;

create or replace function public.get_p2p_transaction_receipt_v2(p_p2p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_receipt jsonb;
  v_snapshot jsonb;
begin
  v_receipt := public.get_p2p_transaction_receipt(p_p2p_order_id);
  select o.beneficiary_account_snapshot into v_snapshot
  from public.p2p_orders o where o.id=p_p2p_order_id;
  return jsonb_set(v_receipt,'{beneficiary_account}',coalesce(v_snapshot,'null'::jsonb),true);
end;
$$;
revoke all on function public.get_p2p_transaction_receipt_v2(uuid) from public,anon;
grant execute on function public.get_p2p_transaction_receipt_v2(uuid) to authenticated;

create or replace function public.get_payment_reconciliation_receipt(p_payment_intent_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_pre_order_id uuid;
  v_product_owner uuid;
begin
  select r.* into v_reconciliation
  from public.authorized_payment_reconciliations r
  where r.payment_intent_id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_RECONCILIATION_NOT_FOUND' using errcode='P0002'; end if;
  select pi.* into v_intent from public.payment_intents pi where pi.id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  select po.id,pr.user_id into v_pre_order_id,v_product_owner
  from public.pre_orders po left join public.products pr on pr.id=po.product_id
  where po.id=v_intent.pre_order_id;

  if not (
    v_reconciliation.buyer_id=auth.uid()
    or v_reconciliation.reviewer_id=auth.uid()
    or v_product_owner=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  v_snapshot := coalesce(v_intent.financial_snapshot->'recipient_snapshot','{}'::jsonb);
  v_result := jsonb_build_object(
    'receipt_type','payment_reconciliation',
    'reconciliation_id',v_reconciliation.id,
    'payment_intent_id',v_intent.id,
    'buyer_id',v_reconciliation.buyer_id,
    'reviewer_id',v_reconciliation.reviewer_id,
    'buyer_transfer_reference',v_reconciliation.buyer_transfer_reference,
    'bank_credit_reference',v_reconciliation.bank_credit_reference,
    'amount',v_reconciliation.credited_amount,
    'currency',v_reconciliation.currency::text,
    'recipient_id',v_reconciliation.recipient_id,
    'credited_at',v_reconciliation.credited_at,
    'evidence_reference',v_reconciliation.evidence_reference,
    'reviewer_note',case when v_reconciliation.reviewer_id=auth.uid() or public.is_agrilink_admin() or public.can_view_agri_finance() then v_reconciliation.reviewer_note else null end,
    'reconciled_at',v_reconciliation.reconciled_at,
    'payment_status',v_intent.status,
    'purpose',v_intent.purpose,
    'pre_order_id',v_intent.pre_order_id,
    'recipient_snapshot',v_snapshot
  );
  return v_result;
end;
$$;
revoke all on function public.get_payment_reconciliation_receipt(uuid) from public,anon;
grant execute on function public.get_payment_reconciliation_receipt(uuid) to authenticated;


create or replace function public.get_my_payment_reconciliation_receipts()
returns table(
  reconciliation_id uuid,
  payment_intent_id uuid,
  credited_amount numeric,
  currency character,
  bank_credit_reference text,
  reconciled_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $
  select r.id,r.payment_intent_id,r.credited_amount,r.currency,
    r.bank_credit_reference,r.reconciled_at
  from public.authorized_payment_reconciliations r
  where public.can_access_financial_receipt(
    'payment_reconciliation',r.id,(select auth.uid())
  )
  order by r.reconciled_at desc nulls last,r.id desc
  limit 100;
$;
revoke all on function public.get_my_payment_reconciliation_receipts() from public,anon;
grant execute on function public.get_my_payment_reconciliation_receipts() to authenticated;

create or replace function public.get_marketplace_payout_receipt(p_payout_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payout public.marketplace_payouts%rowtype;
  v_beneficiary public.marketplace_payout_beneficiaries%rowtype;
begin
  select * into v_payout from public.marketplace_payouts where id=p_payout_id;
  if not found then raise exception 'MARKETPLACE_PAYOUT_NOT_FOUND' using errcode='P0002'; end if;
  if v_payout.status <> 'paid' or v_payout.paid_at is null then
    raise exception 'MARKETPLACE_PAYOUT_NOT_PAID' using errcode='23514';
  end if;
  if not (
    v_payout.recipient_user_id=auth.uid()
    or v_payout.paid_by=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  if v_payout.beneficiary_id is not null then
    select * into v_beneficiary
    from public.marketplace_payout_beneficiaries b
    where b.id=v_payout.beneficiary_id;
  end if;

  return jsonb_build_object(
    'receipt_type','marketplace_payout',
    'payout_id',v_payout.id,
    'recipient_user_id',v_payout.recipient_user_id,
    'payout_type',v_payout.payout_type,
    'amount',v_payout.amount,
    'currency',v_payout.currency::text,
    'status',v_payout.status,
    'payout_reference',v_payout.payout_reference,
    'provider_reference',v_payout.provider_reference,
    'paid_at',v_payout.paid_at,
    'paid_by',v_payout.paid_by,
    'proof_url','Comprovativo bancário privado — acesso restrito',
    'created_at',v_payout.created_at,
    'payment_allocation_id',v_payout.payment_allocation_id,
    'payment_intent_id',(select pa.payment_intent_id from public.payment_allocations pa where pa.id=v_payout.payment_allocation_id),
    'beneficiary_account',case when v_beneficiary.id is null then null else jsonb_build_object(
      'channel',v_beneficiary.channel,
      'account_holder',v_beneficiary.account_holder,
      'masked_account_label',v_beneficiary.masked_account_label,
      'currency',v_beneficiary.currency::text
    ) end
  );
end;
$$;
revoke all on function public.get_marketplace_payout_receipt(uuid) from public,anon;
grant execute on function public.get_marketplace_payout_receipt(uuid) to authenticated;

commit;

    or p_storage_path is null
    or p_storage_path !~ ('^' || v_user::text || '/' || p_receipt_type || '/' || p_entity_id::text || '/[^/]+\.pdf$') then
    raise exception 'INVALID_FINANCIAL_RECEIPT_ARCHIVE' using errcode='22023';
  end if;
  if not public.can_access_financial_receipt(p_receipt_type,p_entity_id,v_user) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id='financial-receipts' and o.name=p_storage_path
  ) then
    raise exception 'FINANCIAL_RECEIPT_OBJECT_NOT_FOUND' using errcode='P0002';
  end if;

  insert into public.financial_receipt_archives(receipt_type,entity_id,storage_path,sha256,created_by)
  values(p_receipt_type,p_entity_id,p_storage_path,lower(p_sha256),v_user)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.archive_financial_receipt(text,uuid,text,text) from public,anon;
grant execute on function public.archive_financial_receipt(text,uuid,text,text) to authenticated;

create or replace function public.get_my_p2p_operations_page(
  p_limit integer default 50,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
)
returns table(
  id uuid,buyer_id uuid,pre_order_id uuid,beneficiary_id uuid,beneficiary_account_id uuid,
  amount numeric,currency character,payment_channel text,status text,transfer_reference text,
  expires_at timestamptz,created_at timestamptz,actor_role text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id,o.buyer_id,o.pre_order_id,o.beneficiary_id,o.beneficiary_account_id,
    o.amount,o.currency,o.payment_channel,o.status,o.transfer_reference,o.expires_at,o.created_at,
    case
      when o.buyer_id=(select auth.uid()) then 'buyer'
      when exists(select 1 from public.p2p_beneficiaries b where b.id=o.beneficiary_id and b.user_id=(select auth.uid())) then 'p2p_beneficiary'
      when exists(select 1 from public.pre_orders po join public.products p on p.id=po.product_id where po.id=o.pre_order_id and p.user_id=(select auth.uid())) then 'seller'
      else 'admin'
    end
  from public.p2p_orders o
  where (select auth.uid()) is not null
    and public.p2p_actor_can_view_order(o.id,(select auth.uid()))
    and (
      p_before_created_at is null
      or o.created_at < p_before_created_at
      or (o.created_at = p_before_created_at and o.id < p_before_id)
    )
  order by o.created_at desc,o.id desc
  limit greatest(1,least(coalesce(p_limit,50),100));
$$;
revoke all on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) from public,anon;
grant execute on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) to authenticated;

create or replace function public.get_p2p_transaction_receipt_v2(p_p2p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_receipt jsonb;
  v_snapshot jsonb;
begin
  v_receipt := public.get_p2p_transaction_receipt(p_p2p_order_id);
  select o.beneficiary_account_snapshot into v_snapshot
  from public.p2p_orders o where o.id=p_p2p_order_id;
  return jsonb_set(v_receipt,'{beneficiary_account}',coalesce(v_snapshot,'null'::jsonb),true);
end;
$$;
revoke all on function public.get_p2p_transaction_receipt_v2(uuid) from public,anon;
grant execute on function public.get_p2p_transaction_receipt_v2(uuid) to authenticated;

create or replace function public.get_payment_reconciliation_receipt(p_payment_intent_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_pre_order_id uuid;
  v_product_owner uuid;
begin
  select r.* into v_reconciliation
  from public.authorized_payment_reconciliations r
  where r.payment_intent_id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_RECONCILIATION_NOT_FOUND' using errcode='P0002'; end if;
  select pi.* into v_intent from public.payment_intents pi where pi.id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  select po.id,pr.user_id into v_pre_order_id,v_product_owner
  from public.pre_orders po left join public.products pr on pr.id=po.product_id
  where po.id=v_intent.pre_order_id;

  if not (
    v_reconciliation.buyer_id=auth.uid()
    or v_reconciliation.reviewer_id=auth.uid()
    or v_product_owner=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  v_snapshot := coalesce(v_intent.financial_snapshot->'recipient_snapshot','{}'::jsonb);
  v_result := jsonb_build_object(
    'receipt_type','payment_reconciliation',
    'reconciliation_id',v_reconciliation.id,
    'payment_intent_id',v_intent.id,
    'buyer_id',v_reconciliation.buyer_id,
    'reviewer_id',v_reconciliation.reviewer_id,
    'buyer_transfer_reference',v_reconciliation.buyer_transfer_reference,
    'bank_credit_reference',v_reconciliation.bank_credit_reference,
    'amount',v_reconciliation.credited_amount,
    'currency',v_reconciliation.currency::text,
    'recipient_id',v_reconciliation.recipient_id,
    'credited_at',v_reconciliation.credited_at,
    'evidence_reference',v_reconciliation.evidence_reference,
    'reviewer_note',case when v_reconciliation.reviewer_id=auth.uid() or public.is_agrilink_admin() or public.can_view_agri_finance() then v_reconciliation.reviewer_note else null end,
    'reconciled_at',v_reconciliation.reconciled_at,
    'payment_status',v_intent.status,
    'purpose',v_intent.purpose,
    'pre_order_id',v_intent.pre_order_id,
    'recipient_snapshot',v_snapshot
  );
  return v_result;
end;
$$;
revoke all on function public.get_payment_reconciliation_receipt(uuid) from public,anon;
grant execute on function public.get_payment_reconciliation_receipt(uuid) to authenticated;

create or replace function public.get_marketplace_payout_receipt(p_payout_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payout public.marketplace_payouts%rowtype;
  v_beneficiary public.marketplace_payout_beneficiaries%rowtype;
begin
  select * into v_payout from public.marketplace_payouts where id=p_payout_id;
  if not found then raise exception 'MARKETPLACE_PAYOUT_NOT_FOUND' using errcode='P0002'; end if;
  if v_payout.status <> 'paid' or v_payout.paid_at is null then
    raise exception 'MARKETPLACE_PAYOUT_NOT_PAID' using errcode='23514';
  end if;
  if not (
    v_payout.recipient_user_id=auth.uid()
    or v_payout.paid_by=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  if v_payout.beneficiary_id is not null then
    select * into v_beneficiary
    from public.marketplace_payout_beneficiaries b
    where b.id=v_payout.beneficiary_id;
  end if;

  return jsonb_build_object(
    'receipt_type','marketplace_payout',
    'payout_id',v_payout.id,
    'recipient_user_id',v_payout.recipient_user_id,
    'payout_type',v_payout.payout_type,
    'amount',v_payout.amount,
    'currency',v_payout.currency::text,
    'status',v_payout.status,
    'payout_reference',v_payout.payout_reference,
    'provider_reference',v_payout.provider_reference,
    'paid_at',v_payout.paid_at,
    'paid_by',v_payout.paid_by,
    'proof_url','Comprovativo bancário privado — acesso restrito',
    'created_at',v_payout.created_at,
    'payment_allocation_id',v_payout.payment_allocation_id,
    'payment_intent_id',(select pa.payment_intent_id from public.payment_allocations pa where pa.id=v_payout.payment_allocation_id),
    'beneficiary_account',case when v_beneficiary.id is null then null else jsonb_build_object(
      'channel',v_beneficiary.channel,
      'account_holder',v_beneficiary.account_holder,
      'masked_account_label',v_beneficiary.masked_account_label,
      'currency',v_beneficiary.currency::text
    ) end
  );
end;
$$;
revoke all on function public.get_marketplace_payout_receipt(uuid) from public,anon;
grant execute on function public.get_marketplace_payout_receipt(uuid) to authenticated;

commit;

    or p_storage_path is null
    or p_storage_path !~ ('^' || v_user::text || '/' || p_receipt_type || '/' || p_entity_id::text || '/[^/]+\.pdf$') then
    raise exception 'INVALID_FINANCIAL_RECEIPT_ARCHIVE' using errcode='22023';
  end if;
  if not public.can_access_financial_receipt(p_receipt_type,p_entity_id,v_user) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id='financial-receipts' and o.name=p_storage_path
  ) then
    raise exception 'FINANCIAL_RECEIPT_OBJECT_NOT_FOUND' using errcode='P0002';
  end if;

  insert into public.financial_receipt_archives(receipt_type,entity_id,storage_path,sha256,created_by)
  values(p_receipt_type,p_entity_id,p_storage_path,lower(p_sha256),v_user)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.archive_financial_receipt(text,uuid,text,text) from public,anon;
grant execute on function public.archive_financial_receipt(text,uuid,text,text) to authenticated;

create or replace function public.get_my_p2p_operations_page(
  p_limit integer default 50,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
)
returns table(
  id uuid,buyer_id uuid,pre_order_id uuid,beneficiary_id uuid,beneficiary_account_id uuid,
  amount numeric,currency character,payment_channel text,status text,transfer_reference text,
  expires_at timestamptz,created_at timestamptz,actor_role text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id,o.buyer_id,o.pre_order_id,o.beneficiary_id,o.beneficiary_account_id,
    o.amount,o.currency,o.payment_channel,o.status,o.transfer_reference,o.expires_at,o.created_at,
    case
      when o.buyer_id=(select auth.uid()) then 'buyer'
      when exists(select 1 from public.p2p_beneficiaries b where b.id=o.beneficiary_id and b.user_id=(select auth.uid())) then 'p2p_beneficiary'
      when exists(select 1 from public.pre_orders po join public.products p on p.id=po.product_id where po.id=o.pre_order_id and p.user_id=(select auth.uid())) then 'seller'
      else 'admin'
    end
  from public.p2p_orders o
  where (select auth.uid()) is not null
    and public.p2p_actor_can_view_order(o.id,(select auth.uid()))
    and (
      p_before_created_at is null
      or o.created_at < p_before_created_at
      or (o.created_at = p_before_created_at and o.id < p_before_id)
    )
  order by o.created_at desc,o.id desc
  limit greatest(1,least(coalesce(p_limit,50),100));
$$;
revoke all on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) from public,anon;
grant execute on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) to authenticated;

create or replace function public.get_p2p_transaction_receipt_v2(p_p2p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_receipt jsonb;
  v_snapshot jsonb;
begin
  v_receipt := public.get_p2p_transaction_receipt(p_p2p_order_id);
  select o.beneficiary_account_snapshot into v_snapshot
  from public.p2p_orders o where o.id=p_p2p_order_id;
  return jsonb_set(v_receipt,'{beneficiary_account}',coalesce(v_snapshot,'null'::jsonb),true);
end;
$$;
revoke all on function public.get_p2p_transaction_receipt_v2(uuid) from public,anon;
grant execute on function public.get_p2p_transaction_receipt_v2(uuid) to authenticated;

create or replace function public.get_payment_reconciliation_receipt(p_payment_intent_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_pre_order_id uuid;
  v_product_owner uuid;
begin
  select r.* into v_reconciliation
  from public.authorized_payment_reconciliations r
  where r.payment_intent_id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_RECONCILIATION_NOT_FOUND' using errcode='P0002'; end if;
  select pi.* into v_intent from public.payment_intents pi where pi.id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  select po.id,pr.user_id into v_pre_order_id,v_product_owner
  from public.pre_orders po left join public.products pr on pr.id=po.product_id
  where po.id=v_intent.pre_order_id;

  if not (
    v_reconciliation.buyer_id=auth.uid()
    or v_reconciliation.reviewer_id=auth.uid()
    or v_product_owner=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  v_snapshot := coalesce(v_intent.financial_snapshot->'recipient_snapshot','{}'::jsonb);
  v_result := jsonb_build_object(
    'receipt_type','payment_reconciliation',
    'reconciliation_id',v_reconciliation.id,
    'payment_intent_id',v_intent.id,
    'buyer_id',v_reconciliation.buyer_id,
    'reviewer_id',v_reconciliation.reviewer_id,
    'buyer_transfer_reference',v_reconciliation.buyer_transfer_reference,
    'bank_credit_reference',v_reconciliation.bank_credit_reference,
    'amount',v_reconciliation.credited_amount,
    'currency',v_reconciliation.currency::text,
    'recipient_id',v_reconciliation.recipient_id,
    'credited_at',v_reconciliation.credited_at,
    'evidence_reference',v_reconciliation.evidence_reference,
    'reviewer_note',case when v_reconciliation.reviewer_id=auth.uid() or public.is_agrilink_admin() or public.can_view_agri_finance() then v_reconciliation.reviewer_note else null end,
    'reconciled_at',v_reconciliation.reconciled_at,
    'payment_status',v_intent.status,
    'purpose',v_intent.purpose,
    'pre_order_id',v_intent.pre_order_id,
    'recipient_snapshot',v_snapshot
  );
  return v_result;
end;
$$;
revoke all on function public.get_payment_reconciliation_receipt(uuid) from public,anon;
grant execute on function public.get_payment_reconciliation_receipt(uuid) to authenticated;


create or replace function public.get_my_payment_reconciliation_receipts()
returns table(
  reconciliation_id uuid,
  payment_intent_id uuid,
  credited_amount numeric,
  currency character,
  bank_credit_reference text,
  reconciled_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $
  select r.id,r.payment_intent_id,r.credited_amount,r.currency,
    r.bank_credit_reference,r.reconciled_at
  from public.authorized_payment_reconciliations r
  where public.can_access_financial_receipt(
    'payment_reconciliation',r.id,(select auth.uid())
  )
  order by r.reconciled_at desc nulls last,r.id desc
  limit 100;
$;
revoke all on function public.get_my_payment_reconciliation_receipts() from public,anon;
grant execute on function public.get_my_payment_reconciliation_receipts() to authenticated;

create or replace function public.get_marketplace_payout_receipt(p_payout_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payout public.marketplace_payouts%rowtype;
  v_beneficiary public.marketplace_payout_beneficiaries%rowtype;
begin
  select * into v_payout from public.marketplace_payouts where id=p_payout_id;
  if not found then raise exception 'MARKETPLACE_PAYOUT_NOT_FOUND' using errcode='P0002'; end if;
  if v_payout.status <> 'paid' or v_payout.paid_at is null then
    raise exception 'MARKETPLACE_PAYOUT_NOT_PAID' using errcode='23514';
  end if;
  if not (
    v_payout.recipient_user_id=auth.uid()
    or v_payout.paid_by=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  if v_payout.beneficiary_id is not null then
    select * into v_beneficiary
    from public.marketplace_payout_beneficiaries b
    where b.id=v_payout.beneficiary_id;
  end if;

  return jsonb_build_object(
    'receipt_type','marketplace_payout',
    'payout_id',v_payout.id,
    'recipient_user_id',v_payout.recipient_user_id,
    'payout_type',v_payout.payout_type,
    'amount',v_payout.amount,
    'currency',v_payout.currency::text,
    'status',v_payout.status,
    'payout_reference',v_payout.payout_reference,
    'provider_reference',v_payout.provider_reference,
    'paid_at',v_payout.paid_at,
    'paid_by',v_payout.paid_by,
    'proof_url','Comprovativo bancário privado — acesso restrito',
    'created_at',v_payout.created_at,
    'payment_allocation_id',v_payout.payment_allocation_id,
    'payment_intent_id',(select pa.payment_intent_id from public.payment_allocations pa where pa.id=v_payout.payment_allocation_id),
    'beneficiary_account',case when v_beneficiary.id is null then null else jsonb_build_object(
      'channel',v_beneficiary.channel,
      'account_holder',v_beneficiary.account_holder,
      'masked_account_label',v_beneficiary.masked_account_label,
      'currency',v_beneficiary.currency::text
    ) end
  );
end;
$$;
revoke all on function public.get_marketplace_payout_receipt(uuid) from public,anon;
grant execute on function public.get_marketplace_payout_receipt(uuid) to authenticated;

commit;

    or p_storage_path is null
    or p_storage_path !~ ('^' || v_user::text || '/' || p_receipt_type || '/' || p_entity_id::text || '/[^/]+\.pdf$') then
    raise exception 'INVALID_FINANCIAL_RECEIPT_ARCHIVE' using errcode='22023';
  end if;
  if not public.can_access_financial_receipt(p_receipt_type,p_entity_id,v_user) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id='financial-receipts' and o.name=p_storage_path
  ) then
    raise exception 'FINANCIAL_RECEIPT_OBJECT_NOT_FOUND' using errcode='P0002';
  end if;

  insert into public.financial_receipt_archives(receipt_type,entity_id,storage_path,sha256,created_by)
  values(p_receipt_type,p_entity_id,p_storage_path,lower(p_sha256),v_user)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.archive_financial_receipt(text,uuid,text,text) from public,anon;
grant execute on function public.archive_financial_receipt(text,uuid,text,text) to authenticated;

create or replace function public.get_my_p2p_operations_page(
  p_limit integer default 50,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
)
returns table(
  id uuid,buyer_id uuid,pre_order_id uuid,beneficiary_id uuid,beneficiary_account_id uuid,
  amount numeric,currency character,payment_channel text,status text,transfer_reference text,
  expires_at timestamptz,created_at timestamptz,actor_role text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id,o.buyer_id,o.pre_order_id,o.beneficiary_id,o.beneficiary_account_id,
    o.amount,o.currency,o.payment_channel,o.status,o.transfer_reference,o.expires_at,o.created_at,
    case
      when o.buyer_id=(select auth.uid()) then 'buyer'
      when exists(select 1 from public.p2p_beneficiaries b where b.id=o.beneficiary_id and b.user_id=(select auth.uid())) then 'p2p_beneficiary'
      when exists(select 1 from public.pre_orders po join public.products p on p.id=po.product_id where po.id=o.pre_order_id and p.user_id=(select auth.uid())) then 'seller'
      else 'admin'
    end
  from public.p2p_orders o
  where (select auth.uid()) is not null
    and public.p2p_actor_can_view_order(o.id,(select auth.uid()))
    and (
      p_before_created_at is null
      or o.created_at < p_before_created_at
      or (o.created_at = p_before_created_at and o.id < p_before_id)
    )
  order by o.created_at desc,o.id desc
  limit greatest(1,least(coalesce(p_limit,50),100));
$$;
revoke all on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) from public,anon;
grant execute on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) to authenticated;

create or replace function public.get_p2p_transaction_receipt_v2(p_p2p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_receipt jsonb;
  v_snapshot jsonb;
begin
  v_receipt := public.get_p2p_transaction_receipt(p_p2p_order_id);
  select o.beneficiary_account_snapshot into v_snapshot
  from public.p2p_orders o where o.id=p_p2p_order_id;
  return jsonb_set(v_receipt,'{beneficiary_account}',coalesce(v_snapshot,'null'::jsonb),true);
end;
$$;
revoke all on function public.get_p2p_transaction_receipt_v2(uuid) from public,anon;
grant execute on function public.get_p2p_transaction_receipt_v2(uuid) to authenticated;

create or replace function public.get_payment_reconciliation_receipt(p_payment_intent_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_pre_order_id uuid;
  v_product_owner uuid;
begin
  select r.* into v_reconciliation
  from public.authorized_payment_reconciliations r
  where r.payment_intent_id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_RECONCILIATION_NOT_FOUND' using errcode='P0002'; end if;
  select pi.* into v_intent from public.payment_intents pi where pi.id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  select po.id,pr.user_id into v_pre_order_id,v_product_owner
  from public.pre_orders po left join public.products pr on pr.id=po.product_id
  where po.id=v_intent.pre_order_id;

  if not (
    v_reconciliation.buyer_id=auth.uid()
    or v_reconciliation.reviewer_id=auth.uid()
    or v_product_owner=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  v_snapshot := coalesce(v_intent.financial_snapshot->'recipient_snapshot','{}'::jsonb);
  v_result := jsonb_build_object(
    'receipt_type','payment_reconciliation',
    'reconciliation_id',v_reconciliation.id,
    'payment_intent_id',v_intent.id,
    'buyer_id',v_reconciliation.buyer_id,
    'reviewer_id',v_reconciliation.reviewer_id,
    'buyer_transfer_reference',v_reconciliation.buyer_transfer_reference,
    'bank_credit_reference',v_reconciliation.bank_credit_reference,
    'amount',v_reconciliation.credited_amount,
    'currency',v_reconciliation.currency::text,
    'recipient_id',v_reconciliation.recipient_id,
    'credited_at',v_reconciliation.credited_at,
    'evidence_reference',v_reconciliation.evidence_reference,
    'reviewer_note',case when v_reconciliation.reviewer_id=auth.uid() or public.is_agrilink_admin() or public.can_view_agri_finance() then v_reconciliation.reviewer_note else null end,
    'reconciled_at',v_reconciliation.reconciled_at,
    'payment_status',v_intent.status,
    'purpose',v_intent.purpose,
    'pre_order_id',v_intent.pre_order_id,
    'recipient_snapshot',v_snapshot
  );
  return v_result;
end;
$$;
revoke all on function public.get_payment_reconciliation_receipt(uuid) from public,anon;
grant execute on function public.get_payment_reconciliation_receipt(uuid) to authenticated;

create or replace function public.get_marketplace_payout_receipt(p_payout_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payout public.marketplace_payouts%rowtype;
  v_beneficiary public.marketplace_payout_beneficiaries%rowtype;
begin
  select * into v_payout from public.marketplace_payouts where id=p_payout_id;
  if not found then raise exception 'MARKETPLACE_PAYOUT_NOT_FOUND' using errcode='P0002'; end if;
  if v_payout.status <> 'paid' or v_payout.paid_at is null then
    raise exception 'MARKETPLACE_PAYOUT_NOT_PAID' using errcode='23514';
  end if;
  if not (
    v_payout.recipient_user_id=auth.uid()
    or v_payout.paid_by=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  if v_payout.beneficiary_id is not null then
    select * into v_beneficiary
    from public.marketplace_payout_beneficiaries b
    where b.id=v_payout.beneficiary_id;
  end if;

  return jsonb_build_object(
    'receipt_type','marketplace_payout',
    'payout_id',v_payout.id,
    'recipient_user_id',v_payout.recipient_user_id,
    'payout_type',v_payout.payout_type,
    'amount',v_payout.amount,
    'currency',v_payout.currency::text,
    'status',v_payout.status,
    'payout_reference',v_payout.payout_reference,
    'provider_reference',v_payout.provider_reference,
    'paid_at',v_payout.paid_at,
    'paid_by',v_payout.paid_by,
    'proof_url','Comprovativo bancário privado — acesso restrito',
    'created_at',v_payout.created_at,
    'payment_allocation_id',v_payout.payment_allocation_id,
    'payment_intent_id',(select pa.payment_intent_id from public.payment_allocations pa where pa.id=v_payout.payment_allocation_id),
    'beneficiary_account',case when v_beneficiary.id is null then null else jsonb_build_object(
      'channel',v_beneficiary.channel,
      'account_holder',v_beneficiary.account_holder,
      'masked_account_label',v_beneficiary.masked_account_label,
      'currency',v_beneficiary.currency::text
    ) end
  );
end;
$$;
revoke all on function public.get_marketplace_payout_receipt(uuid) from public,anon;
grant execute on function public.get_marketplace_payout_receipt(uuid) to authenticated;

commit;
