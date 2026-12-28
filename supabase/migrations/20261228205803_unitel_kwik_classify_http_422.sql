-- Unitel documents HTTP 422 as validation/organization-eligibility failure.
-- It is a definitive non-completion, so it can be retried manually after correction.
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
 elsif p_http_status=422 and p_result_code is not null then v_outcome:='failed';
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
