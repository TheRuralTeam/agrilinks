-- Allow a new KWIK attempt only after a definitive Unitel decline.
-- Unknown outcomes remain locked for reconciliation to prevent duplicate transfers.
alter table private.unitel_kwik_b2c_payout_transactions
  drop constraint if exists unitel_kwik_b2c_payout_transactions_payout_id_key;
create index if not exists idx_unitel_kwik_transactions_payout
  on private.unitel_kwik_b2c_payout_transactions(payout_id,requested_at desc);
create unique index if not exists ux_unitel_kwik_one_unresolved_attempt_per_payout
  on private.unitel_kwik_b2c_payout_transactions(payout_id)
  where outcome in ('processing','succeeded','reconciliation_required');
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
 if exists(select 1 from private.unitel_kwik_b2c_payout_transactions t
   where t.payout_id=p_payout_id and t.outcome in ('processing','succeeded','reconciliation_required')) then
  raise exception 'UNITEL_KWIK_PAYOUT_ALREADY_SUBMITTED_OR_REQUIRES_RECONCILIATION' using errcode='23505';
 end if;
 update public.marketplace_payouts set status='processing',failure_reason=null,updated_at=now() where id=p_payout_id;
 insert into private.unitel_kwik_b2c_payout_transactions(payout_id,originator_conversation_id,created_by)
 values(p_payout_id,p_originator_conversation_id,p_actor_id);
 return query select v_payout.id,p_originator_conversation_id,to_char(v_payout.amount,'FM999999999999990.00'),v_iban;
end;
$$;
