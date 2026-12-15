\set ON_ERROR_STOP on
insert into public.users(id,user_type) values
 ('20000000-0000-4000-8000-000000000021','agricultor'),
 ('20000000-0000-4000-8000-000000000022','comprador');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000021',false);
set role authenticated;
select public.submit_my_marketplace_payout_bank_details(
 'BFA','Titular Teste','nib','123456789012345678901',null,null
);
reset role;
do $insert_assert$
declare v_id uuid;
begin
 select id into v_id from public.marketplace_payout_beneficiaries
 where user_id='20000000-0000-4000-8000-000000000021' and channel='bank_transfer';
 if v_id is null then raise exception 'Bank beneficiary was not inserted'; end if;
 if (select status from public.marketplace_payout_beneficiaries where id=v_id) <> 'pending'
   or (select masked_account_label from public.marketplace_payout_beneficiaries where id=v_id) <> 'NIB •••• 8901' then
  raise exception 'Bank beneficiary status or masked label is incorrect';
 end if;
 if (select account_identifier from private.marketplace_payout_beneficiary_details where beneficiary_id=v_id) <> '123456789012345678901'
   or (select bank_name from private.marketplace_payout_beneficiary_details where beneficiary_id=v_id) <> 'BFA' then
  raise exception 'Private bank details were not persisted';
 end if;
 if exists(select 1 from public.marketplace_payout_audit where beneficiary_id=v_id and metadata::text like '%123456789012345678901%') then
  raise exception 'Raw account number leaked into audit metadata';
 end if;
end
$insert_assert$;

set role authenticated;
select public.submit_my_marketplace_payout_bank_details(
 'BAI','Titular Teste','nib','987654321098765432109',null,'Luanda'
);
reset role;
do $update_assert$
begin
 if (select count(*) from public.marketplace_payout_beneficiaries where user_id='20000000-0000-4000-8000-000000000021' and channel='bank_transfer') <> 1 then
  raise exception 'Resubmission created a duplicate beneficiary row';
 end if;
 if (select account_identifier from private.marketplace_payout_beneficiary_details d join public.marketplace_payout_beneficiaries b on b.id=d.beneficiary_id where b.user_id='20000000-0000-4000-8000-000000000021') <> '987654321098765432109' then
  raise exception 'Resubmission did not update private bank details';
 end if;
 if (select bank_branch from private.marketplace_payout_beneficiary_details d join public.marketplace_payout_beneficiaries b on b.id=d.beneficiary_id where b.user_id='20000000-0000-4000-8000-000000000021') <> 'Luanda' then
  raise exception 'Bank branch was not persisted';
 end if;
end
$update_assert$;
reset role;

select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000022',false);
set role authenticated;
do $role_assert$
begin
 begin
  perform public.submit_my_marketplace_payout_bank_details('BFA','Comprador','nib','123456789012345678901',null,null);
  raise exception 'Unsupported user type unexpectedly submitted payout bank details';
 exception when insufficient_privilege then null;
 end;
end
$role_assert$;
reset role;
