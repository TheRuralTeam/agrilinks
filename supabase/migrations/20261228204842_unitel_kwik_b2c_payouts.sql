-- Unitel KWIK B2C payout orchestration.
-- Beneficiary IBAN remains in private details and is never copied to the provider ledger.
create table if not exists private.unitel_kwik_b2c_payout_transactions (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null unique references public.marketplace_payouts(id) on delete restrict,
  originator_conversation_id text not null unique,
  conversation_id text,
  transaction_id text,
  result_type text,
  result_code text,
  result_description text,
  outcome text not null default 'processing'
    check (outcome in ('processing','succeeded','failed','reconciliation_required','finalized')),
  http_status integer,
  receiver_iban_last4 text,
  receiver_name text,
  debtor_iban_last4 text,
  created_by uuid not null references public.users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_unitel_kwik_payout_transactions_outcome
  on private.unitel_kwik_b2c_payout_transactions(outcome, requested_at desc);
revoke all on private.unitel_kwik_b2c_payout_transactions from public, anon, authenticated;
grant select, insert, update on private.unitel_kwik_b2c_payout_transactions to service_role;

create or replace function public.reserve_unitel_kwik_b2c_payout(p_payout_id uuid,p_originator_conversation_id text,p_actor_id uuid)
returns table(payout_id uuid,originator_conversation_id text,amount text,iban text)
language plpgsql security definer set search_path=''
as $$
declare v_payout public.marketplace_payouts%rowtype; v_iban text;
begin
 if current_setting('request.jwt.claim.role',true)<>'service_role' then raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501'; end if;
 if p_payout_id is null or p_actor_id is null or p_originator_conversation_id !~ '^[A-Za-z0-9_-]{8,80}$' then
  raise exception 'INVALID_UNITEL_PAYOUT_RESERVATION' using errcode='22023';
 end if;
 select p.* into v_payout from public.marketplace_payouts p
 join public.payment_allocations a on a.id=p.payment_allocation_id
 join public.marketplace_payout_beneficiaries b on b.id=p.beneficiary_id and b.user_id=p.recipient_user_id
 where p.id=p_payout_id and p.status='awaiting_manual_payout' and p.currency='AOA'
  and a.status='available' and b.status='verified' for update of p;
 if not found then raise exception 'PAYOUT_NOT_ELIGIBLE_FOR_UNITEL_KWIK' using errcode='23514'; end if;
 if not exists(select 1 from public.users u where u.id=p_actor_id and
  (u.is_root_admin is true or u.is_super_root is true or exists(
   select 1 from public.admin_permissions ap where ap.user_id=u.id and ap.permission='manage_payments'))) then
  raise exception 'PAYMENT_ADMIN_REQUIRED' using errcode='42501';
 end if;
 select upper(regexp_replace(d.account_identifier,'[[:space:]-]','','g')) into v_iban
 from private.marketplace_payout_beneficiary_details d
 where d.beneficiary_id=v_payout.beneficiary_id and d.account_identifier_type='iban' for share;
 if v_iban is null or not private.is_valid_iban(v_iban) then
  raise exception 'VERIFIED_ANGOLA_IBAN_REQUIRED_FOR_KWIK_B2C' using errcode='23514';
 end if;
 if exists(select 1 from private.unitel_kwik_b2c_payout_transactions t where t.payout_id=p_payout_id) then
  raise exception 'UNITEL_KWIK_PAYOUT_ALREADY_SUBMITTED_OR_REQUIRES_RECONCILIATION' using errcode='23505';
 end if;
 update public.marketplace_payouts set status='processing',failure_reason=null,updated_at=now() where id=p_payout_id;
 insert into private.unitel_kwik_b2c_payout_transactions(payout_id,originator_conversation_id,created_by)
 values(p_payout_id,p_originator_conversation_id,p_actor_id);
 return query select v_payout.id,p_originator_conversation_id,to_char(v_payout.amount,'FM999999999999990.00'),v_iban;
end;
$$;

create or replace function public.record_unitel_kwik_b2c_result(
 p_originator_conversation_id text,p_http_status integer,p_conversation_id text,p_result_type text,
 p_result_code text,p_result_description text,p_transaction_id text,p_receiver_iban_last4 text,
 p_receiver_name text,p_debtor_iban_last4 text,p_response_matches boolean
) returns text language plpgsql security definer set search_path=''
as $$
declare v_tx private.unitel_kwik_b2c_payout_transactions%rowtype; v_outcome text;
begin
 if current_setting('request.jwt.claim.role',true)<>'service_role' then raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501'; end if;
 select * into v_tx from private.unitel_kwik_b2c_payout_transactions
 where originator_conversation_id=p_originator_conversation_id for update;
 if not found then raise exception 'UNITEL_KWIK_TRANSACTION_NOT_FOUND' using errcode='P0002'; end if;
 if v_tx.outcome<>'processing' then return v_tx.outcome; end if;
 if p_response_matches and p_result_code='0' and nullif(btrim(p_transaction_id),'') is not null then v_outcome:='succeeded';
 elsif p_response_matches and p_result_code is not null and p_result_code<>'0' then v_outcome:='failed';
 else v_outcome:='reconciliation_required'; end if;
 update private.unitel_kwik_b2c_payout_transactions set
  conversation_id=nullif(left(btrim(coalesce(p_conversation_id,'')),160),''),
  transaction_id=nullif(left(btrim(coalesce(p_transaction_id,'')),160),''),
  result_type=nullif(left(btrim(coalesce(p_result_type,'')),80),''),
  result_code=nullif(left(btrim(coalesce(p_result_code,'')),80),''),
  result_description=nullif(left(btrim(coalesce(p_result_description,'')),500),''),
  outcome=v_outcome,http_status=p_http_status,
  receiver_iban_last4=nullif(right(regexp_replace(coalesce(p_receiver_iban_last4,''),'[^A-Za-z0-9]','','g'),4),''),
  receiver_name=nullif(left(btrim(coalesce(p_receiver_name,'')),160),''),
  debtor_iban_last4=nullif(right(regexp_replace(coalesce(p_debtor_iban_last4,''),'[^A-Za-z0-9]','','g'),4),''),
  responded_at=now(),updated_at=now() where id=v_tx.id;
 if v_outcome='failed' then
  update public.marketplace_payouts set status='failed',
   failure_reason=coalesce(nullif(left(btrim(coalesce(p_result_description,'')),500),''),'Unitel KWIK B2C declined the transfer'),
   updated_at=now() where id=v_tx.payout_id and status='processing';
  insert into public.marketplace_payout_audit(payout_id,actor_id,action,metadata)
  values(v_tx.payout_id,v_tx.created_by,'payout.unitel_kwik_failed',
   jsonb_build_object('originator_conversation_id',p_originator_conversation_id,'conversation_id',p_conversation_id,'result_code',p_result_code,'http_status',p_http_status));
 elsif v_outcome='reconciliation_required' then
  insert into public.marketplace_payout_audit(payout_id,actor_id,action,metadata)
  values(v_tx.payout_id,v_tx.created_by,'payout.unitel_kwik_reconciliation_required',
   jsonb_build_object('originator_conversation_id',p_originator_conversation_id,'conversation_id',p_conversation_id,'result_code',p_result_code,'http_status',p_http_status));
 end if;
 return v_outcome;
end;
$$;

create or replace function public.finalize_unitel_kwik_b2c_payout(p_payout_id uuid,p_originator_conversation_id text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_tx private.unitel_kwik_b2c_payout_transactions%rowtype; v_payout public.marketplace_payouts%rowtype;
begin
 if current_setting('request.jwt.claim.role',true)<>'service_role' then raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501'; end if;
 select * into v_tx from private.unitel_kwik_b2c_payout_transactions
 where payout_id=p_payout_id and originator_conversation_id=p_originator_conversation_id for update;
 if not found or v_tx.outcome not in ('succeeded','finalized') or v_tx.transaction_id is null then
  raise exception 'UNITEL_SUCCESS_CONFIRMATION_REQUIRED' using errcode='23514';
 end if;
 if v_tx.outcome='finalized' then return true; end if;
 select * into v_payout from public.marketplace_payouts where id=p_payout_id for update;
 if not found or v_payout.status<>'processing' or v_payout.beneficiary_id is null
  or not exists(select 1 from public.marketplace_payout_beneficiaries b where b.id=v_payout.beneficiary_id
   and b.user_id=v_payout.recipient_user_id and b.status='verified')
  or not exists(select 1 from public.payment_allocations a where a.id=v_payout.payment_allocation_id
   and a.status='available' and a.recipient_user_id=v_payout.recipient_user_id) then
  raise exception 'PAYOUT_STATE_CHANGED_BEFORE_UNITEL_FINALIZATION' using errcode='23514';
 end if;
 update public.marketplace_payouts set status='paid',payout_reference=v_tx.transaction_id,
  provider_reference=coalesce(v_tx.conversation_id,v_tx.originator_conversation_id),
  paid_at=coalesce(v_tx.responded_at,now()),paid_by=v_tx.created_by,failure_reason=null,updated_at=now()
 where id=p_payout_id;
 update private.unitel_kwik_b2c_payout_transactions set outcome='finalized',finalized_at=now(),updated_at=now() where id=v_tx.id;
 insert into public.marketplace_payout_audit(payout_id,actor_id,action,metadata)
 values(p_payout_id,v_tx.created_by,'payout.unitel_kwik_paid',
  jsonb_build_object('provider','unitel_kwik_b2c','originator_conversation_id',v_tx.originator_conversation_id,
   'conversation_id',v_tx.conversation_id,'transaction_id',v_tx.transaction_id,'result_code',v_tx.result_code,
   'result_description',v_tx.result_description));
 return true;
end;
$$;

revoke all on function public.reserve_unitel_kwik_b2c_payout(uuid,text,uuid) from public,anon,authenticated;
revoke all on function public.record_unitel_kwik_b2c_result(text,integer,text,text,text,text,text,text,text,text,boolean) from public,anon,authenticated;
revoke all on function public.finalize_unitel_kwik_b2c_payout(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_unitel_kwik_b2c_payout(uuid,text,uuid) to service_role;
grant execute on function public.record_unitel_kwik_b2c_result(text,integer,text,text,text,text,text,text,text,text,boolean) to service_role;
grant execute on function public.finalize_unitel_kwik_b2c_payout(uuid,text) to service_role;
