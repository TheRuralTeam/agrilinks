-- P0 financial hardening: compatible payment institutions, strict finance permissions,
-- unique bank-credit references and removal of the legacy P2P completion shortcut.

insert into public.payment_institutions(code,name,institution_type,sort_order)
values
  ('MULTICAIXA_EXPRESS','Multicaixa Express','payment_provider',50),
  ('AFRIMONEY','Afrimoney','mobile_money',60),
  ('PAYPAY','PayPay','payment_provider',70)
on conflict (code) do update
set name=excluded.name,
    institution_type=excluded.institution_type,
    updated_at=now()
where public.payment_institutions.archived_at is null;

create or replace function public.payment_institution_type_for_channel(p_channel text)
returns text
language sql
immutable
set search_path=''
as $$
  select case p_channel
    when 'bank_transfer' then 'bank'
    when 'unitel_money' then 'mobile_money'
    when 'afrimoney' then 'mobile_money'
    when 'multicaixa_express' then 'payment_provider'
    when 'paypay' then 'payment_provider'
    else null
  end;
$$;
revoke all on function public.payment_institution_type_for_channel(text) from public,anon,authenticated;

create or replace function public.admin_create_payment_recipient(
 p_display_name text,p_channel text,p_account_identifier text,p_account_holder text,
 p_bank_name text default null,p_instructions text default null,p_max_amount numeric default null,p_sort_order integer default 100
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare v_id uuid; v_institution_id uuid; v_expected_type text; v_code text;
begin
 perform public.assert_payment_admin();
 v_expected_type:=public.payment_institution_type_for_channel(p_channel);
 v_code:=upper(btrim(coalesce(p_bank_name,'')));
 if v_expected_type is null
    or nullif(btrim(p_display_name),'') is null
    or nullif(btrim(p_account_identifier),'') is null
    or nullif(btrim(p_account_holder),'') is null
    or v_code='' then
   raise exception 'INVALID_ACCOUNT_DATA' using errcode='22023';
 end if;
 if p_max_amount is not null and p_max_amount<=0 then
   raise exception 'INVALID_MAX_AMOUNT' using errcode='22023';
 end if;
 select i.id into v_institution_id
 from public.payment_institutions i
 where i.code=v_code and i.active and i.archived_at is null
   and i.institution_type=v_expected_type;
 if v_institution_id is null then
   raise exception 'ACTIVE_COMPATIBLE_INSTITUTION_REQUIRED' using errcode='22023';
 end if;
 insert into public.payment_authorized_recipients(
  display_name,channel,account_identifier,account_holder,bank_name,instructions,currency,
  active,verified_at,verified_by,max_amount,sort_order,updated_by,created_by,activated_by,institution_id
 )
 values(
  btrim(p_display_name),p_channel,btrim(p_account_identifier),btrim(p_account_holder),
  v_code,nullif(btrim(p_instructions),''),'AOA',false,null,null,p_max_amount,
  greatest(coalesce(p_sort_order,100),0),auth.uid(),auth.uid(),null,v_institution_id
 ) returning id into v_id;
 insert into public.audit_logs(user_id,action,event_type,details)
 values(auth.uid(),'payment_recipient.created','PAYMENT_RECIPIENT_CREATED',
  jsonb_build_object('recipient_id',v_id,'channel',p_channel,'institution_code',v_code));
 return v_id;
end;
$$;

create or replace function public.admin_update_payment_recipient(
 p_recipient_id uuid,p_display_name text,p_channel text,p_account_identifier text,p_account_holder text,
 p_bank_name text default null,p_instructions text default null,p_max_amount numeric default null,p_sort_order integer default 100
) returns boolean
language plpgsql security definer set search_path=''
as $$
declare v_before public.payment_authorized_recipients%rowtype; v_sensitive boolean;
 v_expected_type text; v_institution_id uuid; v_code text;
begin
 perform public.assert_payment_admin();
 v_expected_type:=public.payment_institution_type_for_channel(p_channel);
 v_code:=upper(btrim(coalesce(p_bank_name,'')));
 if v_expected_type is null or nullif(btrim(p_display_name),'') is null
    or nullif(btrim(p_account_identifier),'') is null
    or nullif(btrim(p_account_holder),'') is null or v_code='' then
  raise exception 'INVALID_ACCOUNT_DATA' using errcode='22023';
 end if;
 if p_max_amount is not null and p_max_amount<=0 then
  raise exception 'INVALID_MAX_AMOUNT' using errcode='22023';
 end if;
 select i.id into v_institution_id from public.payment_institutions i
 where i.code=v_code and i.active and i.archived_at is null
   and i.institution_type=v_expected_type;
 if v_institution_id is null then
  raise exception 'ACTIVE_COMPATIBLE_INSTITUTION_REQUIRED' using errcode='22023';
 end if;
 select * into v_before from public.payment_authorized_recipients
 where id=p_recipient_id and archived_at is null for update;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
 v_sensitive:=v_before.channel is distinct from p_channel
  or v_before.account_identifier is distinct from btrim(p_account_identifier)
  or v_before.account_holder is distinct from btrim(p_account_holder)
  or v_before.bank_name is distinct from v_code
  or v_before.institution_id is distinct from v_institution_id;
 update public.payment_authorized_recipients set
  display_name=btrim(p_display_name),channel=p_channel,account_identifier=btrim(p_account_identifier),
  account_holder=btrim(p_account_holder),bank_name=v_code,institution_id=v_institution_id,
  instructions=nullif(btrim(p_instructions),''),max_amount=p_max_amount,
  sort_order=greatest(coalesce(p_sort_order,100),0),
  active=case when v_sensitive then false else active end,
  verified_at=case when v_sensitive then null else verified_at end,
  verified_by=case when v_sensitive then null else verified_by end,
  activated_by=case when v_sensitive then null else activated_by end,
  updated_by=auth.uid(),updated_at=now()
 where id=p_recipient_id;
 insert into public.audit_logs(user_id,action,event_type,details)
 values(auth.uid(),'payment_recipient.updated','PAYMENT_RECIPIENT_UPDATED',
  jsonb_build_object('recipient_id',p_recipient_id,'sensitive_change',v_sensitive,'institution_code',v_code));
 return true;
end;
$$;

create or replace function public.admin_update_payment_institution(
 p_institution_id uuid,p_code text,p_name text,p_institution_type text,p_sort_order integer default 100
) returns boolean language plpgsql security definer set search_path=''
as $$
declare v_code text; v_before public.payment_institutions%rowtype;
begin
 perform public.assert_payment_admin();
 v_code:=upper(regexp_replace(btrim(coalesce(p_code,'')),'[^A-Za-z0-9_]+','_','g'));
 if length(v_code) not between 2 and 40 or nullif(btrim(p_name),'') is null
    or p_institution_type not in ('bank','mobile_money','payment_provider') then
  raise exception 'INVALID_INSTITUTION_DATA' using errcode='22023';
 end if;
 select * into v_before from public.payment_institutions
 where id=p_institution_id and archived_at is null for update;
 if not found then raise exception 'INSTITUTION_NOT_FOUND' using errcode='P0002'; end if;
 if (v_before.code is distinct from v_code or v_before.institution_type is distinct from p_institution_type)
    and exists(select 1 from public.payment_authorized_recipients r where r.institution_id=p_institution_id and r.archived_at is null) then
  raise exception 'INSTITUTION_HAS_LINKED_RECIPIENTS' using errcode='23503';
 end if;
 update public.payment_institutions set code=v_code,name=btrim(p_name),
  institution_type=p_institution_type,sort_order=greatest(coalesce(p_sort_order,100),0),updated_at=now()
 where id=p_institution_id;
 insert into public.audit_logs(user_id,action,event_type,details)
 values(auth.uid(),'payment_institution.updated','PAYMENT_INSTITUTION_UPDATED',
  jsonb_build_object('institution_id',p_institution_id,'code',v_code));
 return true;
end;
$$;

create unique index if not exists authorized_payment_reconciliations_recipient_bank_reference_uidx
on public.authorized_payment_reconciliations(recipient_id,lower(btrim(bank_credit_reference)));

create or replace function public.admin_transition_marketplace_payout(
 p_payout_id uuid,p_action text,p_payout_reference text default null,
 p_proof_url text default null,p_failure_reason text default null
) returns void language plpgsql security definer set search_path=''
as $$
declare v_payout public.marketplace_payouts%rowtype; v_next_status text;
begin
 perform public.assert_payment_admin();
 select * into v_payout from public.marketplace_payouts where id=p_payout_id for update;
 if not found then raise exception 'PAYOUT_NOT_FOUND' using errcode='P0002'; end if;
 if p_action is null then
  raise exception 'INVALID_PAYOUT_ACTION' using errcode='22023';
 elsif p_action='processing' then
  if v_payout.status<>'awaiting_manual_payout' or v_payout.beneficiary_id is null
   or not exists(select 1 from public.marketplace_payout_beneficiaries b where b.id=v_payout.beneficiary_id and b.user_id=v_payout.recipient_user_id and b.status='verified') then
   raise exception 'VERIFIED_BENEFICIARY_REQUIRED_BEFORE_PROCESSING' using errcode='23514';
  end if;
  v_next_status:='processing';
 elsif p_action='paid' then
  if v_payout.status<>'processing' then raise exception 'PAYOUT_MUST_BE_PROCESSING_BEFORE_PAID' using errcode='23514'; end if;
  if nullif(btrim(p_payout_reference),'') is null or nullif(btrim(p_proof_url),'') is null then
   raise exception 'TRANSFER_REFERENCE_AND_PROOF_REQUIRED' using errcode='23514';
  end if;
  if btrim(p_proof_url) not like p_payout_id::text||'/%' then
   raise exception 'PAYOUT_PROOF_MUST_USE_PRIVATE_PAYOUT_FOLDER' using errcode='23514';
  end if;
  if not exists(select 1 from storage.objects o where o.bucket_id='marketplace-payout-proofs' and o.name=btrim(p_proof_url)) then
   raise exception 'PAYOUT_PROOF_FILE_NOT_FOUND_IN_PRIVATE_STORAGE' using errcode='23514';
  end if;
  v_next_status:='paid';
 elsif p_action='failed' then
  if v_payout.status not in ('processing','awaiting_manual_payout') then raise exception 'INVALID_PAYOUT_FAILURE_TRANSITION' using errcode='23514'; end if;
  if nullif(btrim(p_failure_reason),'') is null then raise exception 'FAILURE_REASON_REQUIRED' using errcode='23514'; end if;
  v_next_status:='failed';
 elsif p_action='retry' then
  if v_payout.status<>'failed' or v_payout.beneficiary_id is null
   or not exists(select 1 from public.marketplace_payout_beneficiaries b where b.id=v_payout.beneficiary_id and b.user_id=v_payout.recipient_user_id and b.status='verified') then
   raise exception 'FAILED_PAYOUT_WITH_VERIFIED_BENEFICIARY_REQUIRED' using errcode='23514';
  end if;
  v_next_status:='awaiting_manual_payout';
 elsif p_action='blocked' then
  if v_payout.status in ('paid','cancelled') then raise exception 'TERMINAL_PAYOUT_CANNOT_BE_BLOCKED' using errcode='23514'; end if;
  v_next_status:='blocked';
 elsif p_action='unblock' then
  if v_payout.status<>'blocked' or v_payout.beneficiary_id is null
   or not exists(select 1 from public.marketplace_payout_beneficiaries b where b.id=v_payout.beneficiary_id and b.user_id=v_payout.recipient_user_id and b.status='verified') then
   raise exception 'BLOCKED_PAYOUT_WITH_VERIFIED_BENEFICIARY_REQUIRED' using errcode='23514';
  end if;
  v_next_status:='awaiting_manual_payout';
 elsif p_action='cancelled' then
  if v_payout.status='paid' then raise exception 'PAID_PAYOUT_CANNOT_BE_CANCELLED' using errcode='23514'; end if;
  v_next_status:='cancelled';
 else
  raise exception 'INVALID_PAYOUT_ACTION' using errcode='22023';
 end if;
 update public.marketplace_payouts set status=v_next_status,
  payout_reference=case when v_next_status='paid' then btrim(p_payout_reference) else payout_reference end,
  proof_url=case when v_next_status='paid' then btrim(p_proof_url) else proof_url end,
  paid_at=case when v_next_status='paid' then now() else paid_at end,
  paid_by=case when v_next_status='paid' then auth.uid() else paid_by end,
  failure_reason=case when v_next_status='failed' then btrim(p_failure_reason) else null end,
  updated_at=now() where id=p_payout_id;
 insert into public.marketplace_payout_audit(payout_id,actor_id,action,metadata)
 values(p_payout_id,auth.uid(),'payout.'||v_next_status,jsonb_build_object(
  'previous_status',v_payout.status,
  'payout_reference',case when v_next_status='paid' then btrim(p_payout_reference) else null end,
  'proof_url_present',v_next_status='paid',
  'failure_reason',case when v_next_status='failed' then btrim(p_failure_reason) else null end
 ));
end;
$$;

create or replace function public.admin_complete_p2p_order(p_p2p_order_id uuid,p_note text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
begin
 raise exception 'STRUCTURED_BANK_RECONCILIATION_REQUIRED'
  using errcode='22023',
  hint='Legacy P2P completion is disabled. Use the AgriLink manual payment reconciliation workflow.';
end;
$$;
revoke all on function public.admin_complete_p2p_order(uuid,text) from public,anon,authenticated;

revoke all on function public.admin_create_payment_recipient(text,text,text,text,text,text,numeric,integer) from public,anon;
revoke all on function public.admin_update_payment_recipient(uuid,text,text,text,text,text,text,numeric,integer) from public,anon;
revoke all on function public.admin_update_payment_institution(uuid,text,text,text,integer) from public,anon;
revoke all on function public.admin_transition_marketplace_payout(uuid,text,text,text,text) from public,anon;
grant execute on function public.admin_create_payment_recipient(text,text,text,text,text,text,numeric,integer) to authenticated;
grant execute on function public.admin_update_payment_recipient(uuid,text,text,text,text,text,text,numeric,integer) to authenticated;
grant execute on function public.admin_update_payment_institution(uuid,text,text,text,integer) to authenticated;
grant execute on function public.admin_transition_marketplace_payout(uuid,text,text,text,text) to authenticated;
