\set ON_ERROR_STOP on
insert into public.marketplace_payout_beneficiaries(
 id,user_id,channel,account_holder,masked_account_label,status,created_at
) values(
 '10000000-0000-4000-8000-000000000015','20000000-0000-4000-8000-000000000015',
 'bank_transfer','Titular Teste','NIB •••• 1234','pending',now()
);
insert into private.marketplace_payout_beneficiary_details(
 beneficiary_id,bank_name,account_identifier_type,account_identifier,bic_swift,bank_branch
) values(
 '10000000-0000-4000-8000-000000000015','Banco de Teste','nib','123456789012345678901',null,null
);
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000015',false);
do $status$
declare v record;
begin
 select * into v from public.get_my_marketplace_payout_beneficiary_status_v2();
 if v.bank_name <> 'Banco de Teste'
   or v.account_identifier_type <> 'nib'
   or v.masked_account_label <> 'NIB •••• 1234'
   or v.account_holder <> 'Titular Teste' then
   raise exception 'Owner payout destination readback is incomplete';
 end if;
 if to_jsonb(v) ? 'account_identifier' or to_jsonb(v) ? 'bic_swift' then
   raise exception 'Owner payout status leaked raw bank details';
 end if;
 if has_function_privilege('anon','public.get_my_marketplace_payout_beneficiary_status_v2()','EXECUTE')
   or not has_function_privilege('authenticated','public.get_my_marketplace_payout_beneficiary_status_v2()','EXECUTE') then
   raise exception 'Payout status RPC ACLs are incorrect';
 end if;
end
$status$;
