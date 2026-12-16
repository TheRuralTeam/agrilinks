begin;

create or replace function public.open_p2p_dispute(p_p2p_order_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.p2p_orders%rowtype;
  v_intent public.payment_intents%rowtype;
  v_dispute_id uuid;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if nullif(btrim(p_reason), '') is null or length(btrim(p_reason)) > 500 then
    raise exception 'DISPUTE_REASON_REQUIRED_OR_TOO_LONG';
  end if;

  select * into v_order
  from public.p2p_orders o
  where o.id = p_p2p_order_id
  for update;
  if not found then raise exception 'P2P_ORDER_NOT_FOUND'; end if;

  if v_order.buyer_id is distinct from auth.uid()
    and not exists (
      select 1
      from public.p2p_beneficiaries b
      where b.id = v_order.beneficiary_id
        and b.user_id = auth.uid()
    ) then
    raise exception 'FORBIDDEN';
  end if;

  if v_order.status not in ('payment_submitted', 'payment_detected', 'under_review', 'completed') then
    raise exception 'P2P_PAYMENT_MUST_BE_SUBMITTED_BEFORE_DISPUTE';
  end if;
  if v_order.payment_intent_id is null or nullif(btrim(v_order.transfer_reference), '') is null then
    raise exception 'P2P_PAYMENT_TRACE_REQUIRED_BEFORE_DISPUTE';
  end if;

  select * into v_intent
  from public.payment_intents i
  where i.id = v_order.payment_intent_id
    and i.user_id = v_order.buyer_id
    and i.pre_order_id = v_order.pre_order_id
    and i.purpose = 'p2p_payment'
    and i.amount = v_order.amount
    and i.currency = v_order.currency
    and i.status in ('processing', 'succeeded')
  for share;
  if not found then raise exception 'P2P_PAYMENT_INTENT_NOT_READY_FOR_DISPUTE'; end if;

  insert into public.p2p_disputes (p2p_order_id, opened_by, reason)
  values (v_order.id, auth.uid(), btrim(p_reason))
  returning id into v_dispute_id;

  update public.p2p_orders
  set status = 'disputed', updated_at = now()
  where id = v_order.id;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    v_order.id,
    'p2p.dispute.opened',
    v_order.status,
    'disputed',
    auth.uid(),
    jsonb_build_object('dispute_id', v_dispute_id, 'payment_intent_id', v_intent.id)
  );

  return v_dispute_id;
end;
$function$;

revoke all on function public.open_p2p_dispute(uuid, text) from public, anon;
grant execute on function public.open_p2p_dispute(uuid, text) to authenticated;

commit;
