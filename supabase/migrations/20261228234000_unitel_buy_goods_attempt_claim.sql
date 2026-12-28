begin;

-- One-time claim for a Unitel Buy Goods dispatch. The provider request must
-- never be sent twice for the same payment intent after an ambiguous outcome.
create or replace function public.claim_unitel_buy_goods_attempt(
  p_intent_id uuid,
  p_originator_conversation_id text,
  p_customer_msisdn_last4 text
)
returns table(
  claimed boolean,
  originator_conversation_id text,
  attempt_status text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_intent public.payment_intents%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_existing_originator text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if p_intent_id is null
     or p_originator_conversation_id !~ '^AGL-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or p_customer_msisdn_last4 !~ '^\d{4}$' then
    raise exception 'INVALID_UNITEL_ATTEMPT_CLAIM' using errcode = '22023';
  end if;

  select pi.* into v_intent
  from public.payment_intents as pi
  where pi.id = p_intent_id
    and pi.user_id = auth.uid()
    and pi.provider_id = 'unitel_money'
    and pi.purpose = 'order_payment'
    and pi.status in ('pending','processing')
  for update;

  if not found then
    raise exception 'UNITEL_PAYMENT_INTENT_NOT_AVAILABLE' using errcode = '42501';
  end if;

  select pa.* into v_attempt
  from public.payment_attempts as pa
  where pa.payment_intent_id = v_intent.id
    and pa.provider_id = 'unitel_money'
    and pa.attempt_number = 1
  for update;

  if not found then
    raise exception 'UNITEL_PAYMENT_ATTEMPT_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_existing_originator := v_attempt.request_payload->>'unitel_originator_conversation_id';
  if v_existing_originator is not null then
    return query select false, v_existing_originator, v_attempt.status;
    return;
  end if;

  if v_attempt.provider_reference is not null then
    return query select false, v_attempt.provider_reference, v_attempt.status;
    return;
  end if;

  update public.payment_attempts as pa
  set provider_reference = p_originator_conversation_id,
      status = 'processing',
      request_payload = coalesce(pa.request_payload, '{}'::jsonb) ||
        jsonb_build_object(
          'unitel_originator_conversation_id', p_originator_conversation_id,
          'customer_msisdn_last4', p_customer_msisdn_last4,
          'dispatch_claimed_at', now()
        ),
      updated_at = now()
  where pa.id = v_attempt.id;

  return query select true, p_originator_conversation_id, 'processing'::text;
end;
$function$;

revoke all on function public.claim_unitel_buy_goods_attempt(uuid,text,text) from public, anon;
grant execute on function public.claim_unitel_buy_goods_attempt(uuid,text,text) to authenticated;

comment on function public.claim_unitel_buy_goods_attempt(uuid,text,text) is
'Atomically claims the first Unitel Buy Goods dispatch for an owned intent. Existing claims are returned without allowing a second provider request.';

commit;
