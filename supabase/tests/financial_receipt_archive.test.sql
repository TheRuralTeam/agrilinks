\set ON_ERROR_STOP on
insert into auth.users(id) values
 ('00000000-0000-4000-8000-000000000011'),
 ('00000000-0000-4000-8000-000000000012');
insert into public.users(id,user_type) values
 ('00000000-0000-4000-8000-000000000011','comprador'),
 ('00000000-0000-4000-8000-000000000012','beneficiario');
insert into public.p2p_beneficiaries(id,user_id) values
 ('10000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012');
insert into public.p2p_beneficiary_accounts(id,beneficiary_id,channel,account_identifier,account_holder,currency,active,verified_at)
values('20000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000011','bank_transfer','123456789012','Titular P2P','AOA',true,now());

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
insert into public.p2p_orders(id,buyer_id,beneficiary_id,beneficiary_account_id,amount,currency,payment_channel,status)
values('30000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000011',10000,'AOA','bank_transfer','completed');

do $snapshot$
declare v jsonb;
begin
 select beneficiary_account_snapshot into v from public.p2p_orders where id='30000000-0000-4000-8000-000000000011';
 if v->>'account_identifier' <> '••••9012' or v->>'account_last4' <> '9012' then
  raise exception 'P2P account snapshot was not masked and captured';
 end if;
 if (public.get_p2p_transaction_receipt_v2('30000000-0000-4000-8000-000000000011')->'beneficiary_account'->>'account_identifier') <> '••••9012' then
  raise exception 'P2P v2 receipt did not return the immutable masked account snapshot';
 end if;
end
$snapshot$;

insert into storage.objects(bucket_id,name)
values('financial-receipts','00000000-0000-4000-8000-000000000011/p2p/30000000-0000-4000-8000-000000000011/AGR-P2P-TEST-aaaaaaaaaaaaaaaa-40000000-0000-4000-8000-000000000011.pdf');
select public.archive_financial_receipt(
 'p2p','30000000-0000-4000-8000-000000000011',
 '00000000-0000-4000-8000-000000000011/p2p/30000000-0000-4000-8000-000000000011/AGR-P2P-TEST-aaaaaaaaaaaaaaaa-40000000-0000-4000-8000-000000000011.pdf',
 repeat('a',64)
);
do $archive$
begin
 if (select count(*) from public.financial_receipt_archives where receipt_type='p2p' and entity_id='30000000-0000-4000-8000-000000000011') <> 1 then
  raise exception 'P2P receipt archive row was not created';
 end if;
 if has_function_privilege('anon','public.archive_financial_receipt(text,uuid,text,text)','EXECUTE')
   or not has_function_privilege('authenticated','public.archive_financial_receipt(text,uuid,text,text)','EXECUTE') then
  raise exception 'Receipt archive RPC ACLs are not restricted';
 end if;
end
$archive$;

insert into public.pre_orders(id,product_id,user_id)
values('50000000-0000-4000-8000-000000000011','60000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000011');
insert into public.products(id,user_id)
values('60000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012');
insert into public.payment_intents(id,pre_order_id,status,purpose,financial_snapshot,user_id)
values('70000000-0000-4000-8000-000000000011','50000000-0000-4000-8000-000000000011','succeeded','order_payment',
 jsonb_build_object('recipient_snapshot',jsonb_build_object('display_name','AgriLink Central','account_identifier','••••1234')),
 '00000000-0000-4000-8000-000000000011');
insert into public.authorized_payment_reconciliations(
 id,payment_intent_id,buyer_id,reviewer_id,buyer_transfer_reference,bank_credit_reference,
 credited_amount,currency,recipient_id,credited_at,evidence_reference,reconciled_at
) values(
 '80000000-0000-4000-8000-000000000011','70000000-0000-4000-8000-000000000011',
 '00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012',
 'BUYER-REF','BANK-REF',10000,'AOA','90000000-0000-4000-8000-000000000011',now(),'EV-REF',now()
);
do $payment$
declare v jsonb;
begin
 v:=public.get_payment_reconciliation_receipt('70000000-0000-4000-8000-000000000011');
 if v->>'reconciliation_id' <> '80000000-0000-4000-8000-000000000011'
   or v->'recipient_snapshot'->>'display_name' <> 'AgriLink Central' then
  raise exception 'Payment reconciliation receipt is incomplete';
 end if;
 if (select count(*) from public.get_my_payment_reconciliation_receipts()) <> 1 then
  raise exception 'Reconciliation history pagination returned no buyer record';
 end if;
end
$payment$;

insert into public.marketplace_payout_beneficiaries(id,user_id,channel,account_holder,masked_account_label,currency)
values('a0000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012','bank_transfer','Motorista','••••4321','AOA');
insert into public.payment_allocations(id,payment_intent_id)
values('b0000000-0000-4000-8000-000000000011','70000000-0000-4000-8000-000000000011');
insert into public.marketplace_payouts(
 id,payment_allocation_id,recipient_user_id,payout_type,amount,currency,status,
 provider_reference,payout_reference,paid_at,paid_by,beneficiary_id
) values(
 'c0000000-0000-4000-8000-000000000011','b0000000-0000-4000-8000-000000000011',
 '00000000-0000-4000-8000-000000000012','driver',9200,'AOA','paid','PROVIDER-REF',
 'PAYOUT-REF',now(),'00000000-0000-4000-8000-000000000011','a0000000-0000-4000-8000-000000000011'
);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $payout$
declare v jsonb;
begin
 v:=public.get_marketplace_payout_receipt('c0000000-0000-4000-8000-000000000011');
 if v->>'status' <> 'paid' or v->'beneficiary_account'->>'masked_account_label' <> '••••4321' then
  raise exception 'Marketplace payout receipt is incomplete or exposes wrong beneficiary snapshot';
 end if;
end
$payout$;
