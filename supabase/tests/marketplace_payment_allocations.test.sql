-- Structural regression tests for centralized marketplace allocations.
-- PSP network integration requires a configured sandbox; this suite exercises
-- the database lifecycle with isolated synthetic payment and delivery fixtures.

-- Keep synthetic fixtures isolated and make repeated runs safe.
BEGIN;

do $test$
declare
  v_recipient_nullable boolean;
  v_platform_fee_index boolean;
  v_payment_trigger boolean;
  v_release_trigger boolean;
  v_completion_trigger boolean;
  v_sync_trigger boolean;
  v_release_function boolean;
  v_function_security_definer boolean;
  v_policy_exists boolean;
  v_snapshot_column boolean;
  v_snapshot_trigger boolean;
  v_reconciliation_table boolean;
  v_webhook_purpose_guard boolean;
  v_settlement_uses_snapshot boolean;
  v_payout_trigger boolean;
  v_payout_policy boolean;
  v_payout_rls boolean;
begin
  select not a.attnotnull
  into v_recipient_nullable
  from pg_attribute a
  where a.attrelid = 'public.payment_allocations'::regclass
    and a.attname = 'recipient_user_id'
    and not a.attisdropped;

  if v_recipient_nullable is distinct from true then
    raise exception 'Platform fee allocation must not require a fictitious user recipient';
  end if;

  select exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'ux_payment_allocations_platform_fee'
  ) into v_platform_fee_index;

  if not v_platform_fee_index then
    raise exception 'Platform fee allocation must be unique per payment intent';
  end if;

  select exists (
    select 1 from pg_trigger
    where tgrelid = 'public.payment_intents'::regclass
      and tgname = 'trg_create_marketplace_payment_allocations'
      and not tgisinternal
  ) into v_payment_trigger;

  if not v_payment_trigger then
    raise exception 'Verified payment success must create marketplace allocations';
  end if;

  select exists (
    select 1 from pg_attribute
    where attrelid = 'public.payment_intents'::regclass
      and attname = 'financial_snapshot'
      and not attisdropped
  ) into v_snapshot_column;

  if not v_snapshot_column then
    raise exception 'Payment intents must persist an immutable financial snapshot';
  end if;

  select exists (
    select 1 from pg_trigger
    where tgrelid = 'public.payment_intents'::regclass
      and tgname = 'trg_prevent_payment_snapshot_mutation'
      and not tgisinternal
  ) into v_snapshot_trigger;

  if not v_snapshot_trigger then
    raise exception 'Financial snapshots must be immutable after creation';
  end if;

  select to_regclass('public.authorized_payment_reconciliations') is not null
  into v_reconciliation_table;

  if not v_reconciliation_table then
    raise exception 'Independent bank-credit reconciliation records must exist';
  end if;

  select position('unsupported_payment_purpose' in pg_get_functiondef(
    'public.apply_wallet_payment_webhook(text,text,text,text,text,text,numeric,character)'::regprocedure
  )) > 0 into v_webhook_purpose_guard;

  if not v_webhook_purpose_guard then
    raise exception 'Wallet webhooks must reject marketplace and P2P payment purposes';
  end if;

  select position('freight_commission_amount' in pg_get_functiondef(
    'public.create_freight_settlement_if_ready(uuid)'::regprocedure
  )) > 0 into v_settlement_uses_snapshot;

  if not v_settlement_uses_snapshot then
    raise exception 'Driver settlement must use the captured freight commission from the payment snapshot';
  end if;

  select exists (
    select 1 from pg_trigger
    where tgrelid = 'public.freight_loads'::regclass
      and tgname = 'trg_release_marketplace_allocations_after_buyer_receipt'
      and not tgisinternal
  ) into v_release_trigger;

  select exists (select 1 from pg_trigger where tgrelid = 'public.freight_loads'::regclass and tgname = 'trg_complete_pre_order_after_buyer_receipt' and not tgisinternal)
  into v_completion_trigger;
  select exists (select 1 from pg_trigger where tgrelid = 'public.freight_loads'::regclass and tgname = 'sync_pre_order_after_freight_load_status' and not tgisinternal)
  into v_sync_trigger;
  if v_release_trigger or v_completion_trigger or v_sync_trigger then
    raise exception 'Buyer receipt and freight status must not implicitly mutate finance or commercial state';
  end if;

  if to_regprocedure('public.release_marketplace_allocations_after_buyer_receipt()') is not null
     or to_regprocedure('public.complete_pre_order_after_buyer_receipt()') is not null
     or to_regprocedure('public.sync_pre_order_with_freight_load()') is not null then
    raise exception 'Legacy receipt trigger functions must be retired after trigger removal';
  end if;

  if has_function_privilege('anon','public.admin_release_marketplace_allocations_after_delivery(uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.admin_release_marketplace_allocations_after_delivery(uuid)','EXECUTE') then
    raise exception 'Explicit release RPC grants must exclude anon and allow authenticated requests to be checked by the admin guard';
  end if;

  select (
    position('assert_payment_admin' in pg_get_functiondef(
      'public.admin_release_marketplace_allocations_after_delivery(uuid)'::regprocedure
    )) > 0
    and position('authorized_payment_reconciliations' in pg_get_functiondef(
      'public.admin_release_marketplace_allocations_after_delivery(uuid)'::regprocedure
    )) > 0
    and position('freight_delivery_evidence' in pg_get_functiondef(
      'public.admin_release_marketplace_allocations_after_delivery(uuid)'::regprocedure
    )) > 0
    and position('SEPARATION_OF_DUTIES_REQUIRED_FOR_RELEASE' in pg_get_functiondef(
      'public.admin_release_marketplace_allocations_after_delivery(uuid)'::regprocedure
    )) > 0
  ) into v_release_function;

  if v_release_function is distinct from true then
    raise exception 'Financial release must require admin authorization, bank reconciliation, delivery evidence and four-eyes separation';
  end if;

  select p.prosecdef
  into v_function_security_definer
  from pg_proc p
  where p.oid = 'public.create_marketplace_payment_allocations()'::regprocedure;

  if v_function_security_definer is distinct from true then
    raise exception 'Payment allocation trigger function must execute with controlled privileges';
  end if;

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'payment_allocations'
      and policyname = 'Payment participants can read allocations'
  ) into v_policy_exists;

  if not v_policy_exists then
    raise exception 'Payment allocations must be readable only by participants and admins';
  end if;

  select exists (
    select 1 from pg_trigger
    where tgrelid = 'public.payment_allocations'::regclass
      and tgname = 'trg_create_marketplace_payout_intent'
      and not tgisinternal
  ) into v_payout_trigger;

  if not v_payout_trigger then
    raise exception 'Available seller and driver allocations must create payout intents';
  end if;

  if to_regclass('public.marketplace_payouts') is null then
    raise exception 'Separate marketplace payout intent table must exist';
  end if;

  select c.relrowsecurity
  into v_payout_rls
  from pg_class c
  where c.oid = 'public.marketplace_payouts'::regclass;

  if v_payout_rls is distinct from true then
    raise exception 'Marketplace payout intents must enforce row-level security';
  end if;

  select exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'marketplace_payouts'
      and policyname = 'Payout participants can read their payout status'
  ) into v_payout_policy;

  if not v_payout_policy then
    raise exception 'Only payout recipients and admins may read payout statuses';
  end if;

  if has_table_privilege('authenticated', 'public.marketplace_payouts', 'INSERT')
     or has_table_privilege('authenticated', 'public.marketplace_payouts', 'UPDATE')
     or has_table_privilege('authenticated', 'public.marketplace_payouts', 'DELETE') then
    raise exception 'Clients must not mutate payout intents directly';
  end if;

  if has_table_privilege('authenticated', 'public.payment_allocations', 'INSERT')
     or has_table_privilege('authenticated', 'public.payment_allocations', 'UPDATE')
     or has_table_privilege('authenticated', 'public.payment_allocations', 'DELETE') then
    raise exception 'Clients must not be able to mutate financial allocations directly';
  end if;

  raise notice 'PASS: centralized allocations, unique platform fee, and explicit four-eyes admin release';
end;
$test$;


-- Exercise the complete financial gate against isolated fixture records.
do $behavior$
declare
  v_buyer uuid := '41000000-0000-0000-0000-000000000001';
  v_supplier uuid := '41000000-0000-0000-0000-000000000002';
  v_driver uuid := '41000000-0000-0000-0000-000000000003';
  v_reviewer uuid := '41000000-0000-0000-0000-000000000004';
  v_releaser uuid := '41000000-0000-0000-0000-000000000005';
  v_recipient uuid := '41000000-0000-0000-0000-000000000006';
  v_product uuid := '42000000-0000-0000-0000-000000000001';
  v_pre_order uuid := '43000000-0000-0000-0000-000000000001';
  v_order uuid := '44000000-0000-0000-0000-000000000001';
  v_load uuid := '45000000-0000-0000-0000-000000000001';
  v_intent uuid := '46000000-0000-0000-0000-000000000001';
  v_total numeric(15,2);
  v_seller_amount numeric(15,2);
  v_driver_amount numeric(15,2);
  v_fee_amount numeric(15,2);
  v_blocked_count integer;
  v_available_count integer;
  v_payout_count integer;
  v_release_count integer;
  v_release_audit_count integer;
  v_release_audit_before integer;
begin
  insert into public.users(id,verified)
  values
    (v_buyer,false),
    (v_supplier,true),
    (v_driver,true),
    (v_reviewer,true),
    (v_releaser,true);
  insert into auth.users(id)
  values (v_buyer),(v_reviewer)
  on conflict (id) do nothing;

  insert into public.payment_authorized_recipients(
    id,display_name,channel,account_identifier,account_holder,currency,
    active,verified_at,verified_by
  ) values (
    v_recipient,'AgriLink Test Treasury','bank_transfer',
    'vault:test:agrilink-001','AgriLink Test Treasury','AOA',
    true,now(),v_reviewer
  );

  insert into public.products(id,user_id) values (v_product,v_supplier);
  insert into public.pre_orders(id,product_id,user_id,status,payment_status,total_price)
  values (v_pre_order,v_product,v_buyer,'accepted','unpaid',1000);
  insert into public.orders(id,pre_order_id) values (v_order,v_pre_order);
  insert into public.freight_loads(
    id,created_by,driver_id,buyer_id,supplier_id,pre_order_id,order_id,
    status,driver_quote_status,offered_price,driver_offered_price,currency
  ) values (
    v_load,v_supplier,v_driver,v_buyer,v_supplier,v_pre_order,v_order,
    'in_transit','approved',100,100,'Kz'
  );
  insert into public.payment_intents(
    id,user_id,pre_order_id,provider_reference,amount,currency,purpose,status,financial_snapshot
  )
  values (
    v_intent,v_buyer,v_pre_order,'BUYER-TRANSFER-TEST-001',
    1100,'AOA','order_payment','processing',
    jsonb_build_object(
      'payment_intent_id',v_intent,
      'pre_order_id',v_pre_order,
      'buyer_id',v_buyer,
      'product_gross',1000,
      'freight_gross',100,
      'total_amount',1100,
      'currency','AOA',
      'supplier_id',v_supplier,
      'driver_id',v_driver,
      'freight_load_id',v_load,
      'recipient_id',v_recipient,
      'supplier_commission_rate',10,
      'supplier_commission_amount',100,
      'supplier_net_amount',900,
      'freight_commission_rate',10,
      'freight_commission_amount',10,
      'driver_net_amount',90
    )
  );

  -- The release RPC is called as the separate finance administrator.
  perform set_config('request.jwt.claim.sub',v_releaser::text,true);
  perform set_config('test.is_admin','true',true);

  -- Synthetic independent bank-credit reconciliation by reviewer 1.
  -- A reconciliation row must independently match the immutable payment
  -- intent; mere row existence cannot authorize allocation release.
  insert into public.authorized_payment_reconciliations(
    payment_intent_id,buyer_id,reviewer_id,buyer_transfer_reference,
    bank_credit_reference,credited_amount,currency,recipient_id,
    credited_at,evidence_reference
  ) values (
    v_intent,v_buyer,v_reviewer,'BUYER-TRANSFER-TEST-001',
    'BANK-CREDIT-MISMATCH-001',1099,'AOA',v_recipient,
    now(),'synthetic://bank-credit-evidence/mismatch'
  );
  begin
    perform public.admin_release_marketplace_allocations_after_delivery(v_load);
    raise exception 'Release unexpectedly accepted a bank-credit amount that differs from the payment intent';
  exception when check_violation then
    null;
  end;

  execute 'alter table public.authorized_payment_reconciliations disable trigger trg_prevent_payment_reconciliation_mutation';
  delete from public.authorized_payment_reconciliations where payment_intent_id=v_intent;
  execute 'alter table public.authorized_payment_reconciliations enable trigger trg_prevent_payment_reconciliation_mutation';

  insert into public.authorized_payment_reconciliations(
    payment_intent_id,buyer_id,reviewer_id,buyer_transfer_reference,
    bank_credit_reference,credited_amount,currency,recipient_id,
    credited_at,evidence_reference
  ) values (
    v_intent,v_buyer,v_reviewer,'BUYER-TRANSFER-TEST-001',
    'BANK-CREDIT-TEST-001',1100,'AOA',v_recipient,
    now(),'synthetic://bank-credit-evidence/001'
  );

  -- A reconciled success creates three allocations, all initially blocked.
  update public.payment_intents
  set status='succeeded',completed_at=now()
  where id=v_intent;
  update public.pre_orders set payment_status='paid' where id=v_pre_order;

  select
    round(sum(amount),2),
    round(sum(amount) filter (where allocation_type='seller'),2),
    round(sum(amount) filter (where allocation_type='driver'),2),
    round(sum(amount) filter (where allocation_type='platform_fee'),2),
    count(*) filter (where status='blocked')
  into v_total,v_seller_amount,v_driver_amount,v_fee_amount,v_blocked_count
  from public.payment_allocations
  where payment_intent_id=v_intent;

  if v_total <> 1100 or v_seller_amount <> 900
     or v_driver_amount <> 90 or v_fee_amount <> 110
     or v_blocked_count <> 3 then
    raise exception 'Payment allocations do not reconcile or were not held: total %, seller %, driver %, fee %, blocked %',
      v_total,v_seller_amount,v_driver_amount,v_fee_amount,v_blocked_count;
  end if;

  begin
    update public.payment_intents
    set financial_snapshot = financial_snapshot || jsonb_build_object('total_amount', 1)
    where id = v_intent;
    raise exception 'Financial snapshot mutation unexpectedly succeeded';
  exception when check_violation then
    null;
  end;

  insert into public.freight_delivery_evidence(id,freight_load_id,driver_id)
  values ('47000000-0000-0000-0000-000000000001',v_load,v_driver);

  update public.freight_loads
  set status='delivered',
      supplier_handover_confirmed_at=now(),
      driver_pickup_confirmed_at=now(),
      driver_delivery_confirmed_at=now()
  where id=v_load;

  if exists (
    select 1 from public.payment_allocations
    where payment_intent_id=v_intent and status <> 'blocked'
  ) or exists (select 1 from public.marketplace_payouts) then
    raise exception 'Driver delivery declaration released funds or created payout intents before buyer receipt';
  end if;

  -- Remove evidence after delivery is recorded to prove the release RPC checks
  -- evidence independently, not merely the logistics status/timestamps.
  delete from public.freight_delivery_evidence where freight_load_id=v_load;
  update public.freight_loads set buyer_receipt_confirmed_at=now() where id=v_load;

  select count(*) filter (where status='blocked'),
         count(*) filter (where status='available')
  into v_blocked_count,v_available_count
  from public.payment_allocations
  where payment_intent_id=v_intent;

  if v_blocked_count <> 3 or v_available_count <> 0 then
    raise exception 'Buyer receipt must remain logistics-only and keep all allocations blocked';
  end if;

  if exists (select 1 from public.marketplace_payouts)
     or exists (select 1 from public.freight_settlements) then
    raise exception 'Buyer receipt must not create financial payout or settlement records';
  end if;

  if (select status from public.pre_orders where id=v_pre_order) <> 'accepted' then
    raise exception 'Buyer receipt must not advance commercial pre-order status';
  end if;

  perform set_config('request.jwt.claim.sub',v_releaser::text,true);
  perform set_config('test.is_admin','true',true);
  begin
    perform public.admin_release_marketplace_allocations_after_delivery(v_load);
    raise exception 'Release unexpectedly succeeded without delivery evidence';
  exception when check_violation then
    null;
  end;

  insert into public.freight_delivery_evidence(id,freight_load_id,driver_id)
  values ('47000000-0000-0000-0000-000000000001',v_load,v_driver);

  -- A successful payment intent is not sufficient without a separate bank-credit
  -- reconciliation record.
  -- Test-only fixture reset: bypass the append-only guard solely to remove the
  -- synthetic reconciliation row for the negative RPC assertion.
  execute 'alter table public.authorized_payment_reconciliations disable trigger trg_prevent_payment_reconciliation_mutation';
  delete from public.authorized_payment_reconciliations where payment_intent_id=v_intent;
  execute 'alter table public.authorized_payment_reconciliations enable trigger trg_prevent_payment_reconciliation_mutation';
  begin
    perform public.admin_release_marketplace_allocations_after_delivery(v_load);
    raise exception 'Release unexpectedly succeeded without bank-credit reconciliation';
  exception when check_violation then
    null;
  end;
  insert into public.authorized_payment_reconciliations(
    payment_intent_id,buyer_id,reviewer_id,buyer_transfer_reference,
    bank_credit_reference,credited_amount,currency,recipient_id,
    credited_at,evidence_reference
  ) values (
    v_intent,v_buyer,v_reviewer,'BUYER-TRANSFER-TEST-001',
    'BANK-CREDIT-TEST-001',1100,'AOA',v_recipient,
    now(),'synthetic://bank-credit-evidence/001'
  );

  -- The same administrator cannot reconcile and release the same payment.
  perform set_config('request.jwt.claim.sub',v_reviewer::text,true);
  begin
    perform public.admin_release_marketplace_allocations_after_delivery(v_load);
    raise exception 'Release unexpectedly allowed the bank-credit reviewer to release funds';
  exception when insufficient_privilege then
    null;
  end;

  -- A non-admin must also be rejected before any financial mutation.
  perform set_config('request.jwt.claim.sub',v_releaser::text,true);
  perform set_config('test.is_admin','false',true);
  begin
    perform public.admin_release_marketplace_allocations_after_delivery(v_load);
    raise exception 'Release unexpectedly allowed a non-admin';
  exception when insufficient_privilege then
    null;
  end;
  perform set_config('test.is_admin','true',true);

  -- Allocation recipients and split amounts must still match the immutable
  -- payment snapshot at the exact moment of release.
  update public.payment_allocations
  set recipient_user_id=v_buyer
  where payment_intent_id=v_intent and allocation_type='seller';
  begin
    perform public.admin_release_marketplace_allocations_after_delivery(v_load);
    raise exception 'Release unexpectedly accepted a seller allocation for the wrong recipient';
  exception when check_violation then
    null;
  end;
  update public.payment_allocations
  set recipient_user_id=v_supplier, amount=899
  where payment_intent_id=v_intent and allocation_type='seller';
  begin
    perform public.admin_release_marketplace_allocations_after_delivery(v_load);
    raise exception 'Release unexpectedly accepted a seller allocation with the wrong amount';
  exception when check_violation then
    null;
  end;
  update public.payment_allocations
  set amount=900
  where payment_intent_id=v_intent and allocation_type='seller';

  -- Reviewer and releaser are distinct authorized administrators.
  select public.admin_release_marketplace_allocations_after_delivery(v_load)
    into v_release_count;

  if v_release_count <> 3 then
    raise exception 'Explicit admin release must release exactly three reconciled allocations';
  end if;

  select count(*) into v_available_count
  from public.payment_allocations
  where payment_intent_id=v_intent and status='available';
  if v_available_count <> 3 then
    raise exception 'Explicit admin release did not make the three allocations available';
  end if;

  select count(*) into v_payout_count
  from public.marketplace_payouts mp
  where mp.status = 'awaiting_beneficiary_verification'
    and mp.amount in (900,90)
    and mp.recipient_user_id in (v_supplier,v_driver);
  if v_payout_count <> 2 then
    raise exception 'Explicit release must create separate supplier and driver payout intents';
  end if;

  if not exists (
    select 1 from public.freight_settlements
    where freight_load_id=v_load and gross_amount=100
      and agrilink_commission=10 and driver_amount=90
  ) then
    raise exception 'Freight settlement must use the reconciled immutable snapshot';
  end if;

  -- The release command must leave an immutable audit record.
  select count(*) into v_release_audit_count
  from public.audit_logs
  where action='marketplace.allocations.released'
    and details->>'freight_load_id'=v_load::text;
  if v_release_audit_count <> 1 then
    raise exception 'Successful financial release must create exactly one audit record';
  end if;

  -- Repeated command is idempotent and does not duplicate payouts/audit rows.
  v_release_audit_before := v_release_audit_count;
  select public.admin_release_marketplace_allocations_after_delivery(v_load)
    into v_release_count;
  select count(*) into v_release_audit_count
  from public.audit_logs
  where action='marketplace.allocations.released'
    and details->>'freight_load_id'=v_load::text;
  if v_release_count <> 0
     or (select count(*) from public.marketplace_payouts) <> 2
     or v_release_audit_count <> v_release_audit_before then
    raise exception 'Repeated financial release must be idempotent and must not duplicate audit records';
  end if;

  if exists (
    select 1 from public.marketplace_payouts
    where status = 'paid'
      and (paid_at is null or payout_reference is null)
  ) then
    raise exception 'Payouts cannot be marked paid without timestamp and transfer reference';
  end if;

  raise notice 'PASS: bank reconciliation + evidence-backed receipt + explicit four-eyes financial release';
end;
$behavior$;


-- Admin beneficiary review and manual payout state machine.
do $admin_payouts$
declare
  v_admin uuid := '41000000-0000-0000-0000-000000000099';
  v_supplier uuid := '41000000-0000-0000-0000-000000000002';
  v_driver uuid := '41000000-0000-0000-0000-000000000003';
  v_supplier_beneficiary uuid;
  v_driver_beneficiary uuid;
  v_supplier_payout uuid;
  v_driver_payout uuid;
begin
  insert into public.users(id) values(v_admin) on conflict do nothing;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('test.is_admin', 'true', true);

  if has_column_privilege('authenticated','public.marketplace_payout_beneficiaries','provider_beneficiary_ref','SELECT') then
    raise exception 'Provider beneficiary token must not be exposed through the client Data API';
  end if;

  if has_table_privilege('authenticated','public.marketplace_payout_audit','INSERT')
     or has_table_privilege('authenticated','public.marketplace_payout_audit','UPDATE')
     or has_table_privilege('authenticated','public.marketplace_payout_audit','DELETE') then
    raise exception 'Payout audit must be append-only through controlled backend functions';
  end if;

  select id into v_supplier_payout
  from public.marketplace_payouts where recipient_user_id=v_supplier;
  select id into v_driver_payout
  from public.marketplace_payouts where recipient_user_id=v_driver;

  if v_supplier_payout is null or v_driver_payout is null then
    raise exception 'Expected distinct supplier and driver payout intents';
  end if;

  v_supplier_beneficiary := public.admin_register_marketplace_payout_beneficiary(
    v_supplier,'bank_transfer','vault:beneficiary:supplier-01','Supplier Test','IBAN •••• 1024'
  );
  v_driver_beneficiary := public.admin_register_marketplace_payout_beneficiary(
    v_driver,'bank_transfer','vault:beneficiary:driver-01','Driver Test','IBAN •••• 2048'
  );

  perform public.admin_review_marketplace_payout_beneficiary(v_supplier_beneficiary,'verified',null);
  perform public.admin_review_marketplace_payout_beneficiary(v_driver_beneficiary,'verified',null);

  if (select status from public.marketplace_payouts where id=v_supplier_payout) <> 'awaiting_manual_payout'
     or (select status from public.marketplace_payouts where id=v_driver_payout) <> 'awaiting_manual_payout' then
    raise exception 'Verified beneficiary did not unlock the corresponding payout intents';
  end if;

  begin
    perform public.admin_transition_marketplace_payout(v_supplier_payout,'processing',null,null,null);
    perform public.admin_transition_marketplace_payout(v_supplier_payout,'paid',null,null,null);
    raise exception 'Paid transition unexpectedly accepted missing transfer evidence';
  exception when check_violation then
    null;
  end;

  insert into storage.objects(bucket_id,name)
  values('marketplace-payout-proofs',v_supplier_payout::text || '/proof/bank-confirmation.pdf');

  perform public.admin_transition_marketplace_payout(v_supplier_payout,'processing',null,null,null);
  perform public.admin_transition_marketplace_payout(
    v_supplier_payout,'paid','BANK-TRANSFER-TEST-001',
    v_supplier_payout::text || '/proof/bank-confirmation.pdf',null
  );

  if (select status from public.marketplace_payouts where id=v_supplier_payout) <> 'paid'
     or (select paid_at from public.marketplace_payouts where id=v_supplier_payout) is null
     or (select paid_by from public.marketplace_payouts where id=v_supplier_payout) <> v_admin then
    raise exception 'Paid payout lacks required audit fields';
  end if;

  perform public.admin_transition_marketplace_payout(v_driver_payout,'processing',null,null,null);
  begin
    perform public.admin_review_marketplace_payout_beneficiary(v_driver_beneficiary,'disabled','Tentativa durante processamento');
    raise exception 'Processing payout beneficiary unexpectedly disabled';
  exception when check_violation then
    null;
  end;
  perform public.admin_transition_marketplace_payout(v_driver_payout,'failed',null,null,'Bank transfer rejected');
  perform public.admin_transition_marketplace_payout(v_driver_payout,'retry',null,null,null);
  if (select status from public.marketplace_payouts where id=v_driver_payout) <> 'awaiting_manual_payout' then
    raise exception 'Failed payout retry did not return to manual payout queue';
  end if;

  raise notice 'PASS: beneficiary review, restricted token visibility, separate payout processing, evidence-gated paid state and retry';
end;
$admin_payouts$;

ROLLBACK;
