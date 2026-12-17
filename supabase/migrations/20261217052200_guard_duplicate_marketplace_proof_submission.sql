-- Prevent the initial proof RPC from being replayed after the ten-minute edit window.
-- Only a fresh pending intent without a previously submitted proof can enter this function.
create or replace function public.submit_authorized_recipient_payment_proof_with_file(
 p_intent_id uuid,p_transfer_reference text,p_note text,p_proof_path text
) returns boolean language plpgsql security definer set search_path=''
as $$
declare v_intent public.payment_intents%rowtype; v_ok boolean;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501';end if;
 select * into v_intent from public.payment_intents where id=p_intent_id and user_id=auth.uid() for update;
 if not found then raise exception 'PAYMENT_NOT_FOUND' using errcode='P0002';end if;
 if v_intent.provider_id<>'agrilink_authorized_recipient'
   or v_intent.purpose<>'order_payment'
   or v_intent.status<>'pending'
   or v_intent.payment_proof_submitted_at is not null
   or v_intent.payment_proof_path is not null
   or v_intent.succeeded_at is not null then
   raise exception 'PAYMENT_PROOF_ALREADY_SUBMITTED' using errcode='22023';
 end if;
 if p_transfer_reference is null or length(btrim(p_transfer_reference)) not between 3 and 255
   or (p_note is not null and length(p_note)>500) then
   raise exception 'TRANSFER_REFERENCE_REQUIRED' using errcode='22023';
 end if;
 perform private.assert_marketplace_payment_proof(p_intent_id,p_proof_path);
 v_ok:=public.submit_authorized_recipient_payment_proof(p_intent_id,btrim(p_transfer_reference),nullif(left(coalesce(p_note,''),500),''));
 if not v_ok then return false;end if;
 update public.payment_intents set payment_proof_path=p_proof_path,
   payment_proof_submitted_at=now(),updated_at=now()
 where id=p_intent_id and user_id=auth.uid() and status='processing'
   and payment_proof_submitted_at is null and payment_proof_path is null;
 if not found then raise exception 'PAYMENT_PROOF_SUBMISSION_FAILED';end if;
 return true;
end $$;
