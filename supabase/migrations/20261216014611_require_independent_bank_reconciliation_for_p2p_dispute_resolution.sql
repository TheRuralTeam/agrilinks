begin;

create or replace function public.admin_reconcile_disputed_p2p_order(
  p_p2p_order_id uuid,
  p_bank_credit_reference text,
  p_credited_amount numeric,
  p_credited_at timestamptz,
  p_evidence_reference text,
  p_reviewer_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.p2p_orders%rowtype;
  v_intent public.payment_intents%rowtype;
  v_updated integer;
begin
  if auth.uid() is null or not (
    public.is_root_admin(auth.uid())
    or public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) then
    raise exception 'PAYMENT_ADMIN_REQUIRED';
  end if;

  if nullif(btrim(p_bank_credit_reference), '') is null
    or length(btrim(p_bank_credit_reference)) > 160
    or nullif(btrim(p_evidence_reference), '') is null
    or length(btrim(p_evidence_reference)) > 255
    or p_credited_amount is null
    or p_credited_at is null
    or p_credited_at > now() + interval '5 minutes'
    or (p_reviewer_note is not null and length(p_reviewer_note) > 500) then
    raise exception 'BANK_RECONCILIATION_DATA_REQUIRED';
  end if;

  select * into v_order
  from public.p2p_orders o
  where o.id = p_p2p_order_id
    and o.status = 'disputed'
    and o.payment_channel = 'bank_transfer'
    and o.currency = 'AOA'
    and o.pre_order_id is not null
    and o.payment_intent_id is not null
  for update;
  if not found then raise exception 'P2P_DISPUTED_ORDER_NOT_READY_FOR_RECONCILIATION'; end if;

  if v_order.bank_reconciled_at is not null
    or v_order.bank_reconciled_by is not null
    or v_order.bank_credit_reference is not null then
    raise exception 'P2P_DISPUTE_ALREADY_BANK_RECONCILED';
  end if;

  if v_order.buyer_id = auth.uid()
    or exists (
      select 1 from public.p2p_beneficiaries b
      where b.id = v_order.beneficiary_id and b.user_id = auth.uid()
    )
    or exists (
      select 1 from public.pre_orders po
      join public.products p on p.id = po.product_id
      where po.id = v_order.pre_order_id and p.user_id = auth.uid()
    ) then
    raise exception 'INDEPENDENT_BANK_RECONCILIATION_REQUIRED';
  end if;

  if p_credited_amount <> v_order.amount or p_credited_at < v_order.created_at then
    raise exception 'BANK_CREDIT_AMOUNT_OR_DATE_MISMATCH';
  end if;

  select * into v_intent
  from public.payment_intents i
  where i.id = v_order.payment_intent_id
    and i.user_id = v_order.buyer_id
    and i.pre_order_id = v_order.pre_order_id
    and i.purpose = 'p2p_payment'
    and i.amount = v_order.amount
    and i.currency = v_order.currency
    and i.status = 'processing'
  for update;
  if not found then raise exception 'P2P_PAYMENT_INTENT_NOT_READY'; end if;

  update public.payment_intents
  set status = 'succeeded',
      succeeded_at = now(),
      completed_at = now(),
      updated_at = now()
  where id = v_intent.id and status = 'processing';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_PAYMENT_INTENT_UPDATE_FAILED'; end if;

  update public.payment_attempts
  set status = 'succeeded', completed_at = now(), updated_at = now()
  where payment_intent_id = v_intent.id and attempt_number = 1 and status = 'processing';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_PAYMENT_ATTEMPT_UPDATE_FAILED'; end if;

  update public.p2p_orders
  set bank_credit_reference = btrim(p_bank_credit_reference),
      bank_evidence_reference = btrim(p_evidence_reference),
      bank_credited_amount = p_credited_amount,
      bank_credited_at = p_credited_at,
      bank_reconciled_by = auth.uid(),
      bank_reconciled_at = now(),
      beneficiary_note = coalesce(nullif(btrim(p_reviewer_note), ''), beneficiary_note),
      updated_at = now()
  where id = v_order.id and status = 'disputed'
    and bank_reconciled_at is null;
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_DISPUTED_BANK_RECONCILIATION_UPDATE_FAILED'; end if;

  update public.pre_orders
  set payment_status = 'paid', updated_at = now()
  where id = v_order.pre_order_id
    and user_id = v_order.buyer_id
    and coalesce(payment_status, 'unpaid') = 'unpaid';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'PRE_ORDER_PAYMENT_UPDATE_FAILED'; end if;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    v_order.id,
    'p2p.bank_credit.reconciled_during_dispute',
    'disputed',
    'disputed',
    auth.uid(),
    jsonb_build_object(
      'payment_intent_id', v_intent.id,
      'bank_credit_reference', btrim(p_bank_credit_reference),
      'evidence_reference', btrim(p_evidence_reference),
      'credited_amount', p_credited_amount,
      'credited_at', p_credited_at,
      'reviewer_note', nullif(btrim(p_reviewer_note), ''),
      'dispute_resolution_still_required', true
    )
  );

  insert into public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  values (
    v_order.beneficiary_id,
    auth.uid(),
    'p2p.bank_credit.reconciled_during_dispute',
    jsonb_build_object(
      'p2p_order_id', v_order.id,
      'payment_intent_id', v_intent.id,
      'bank_credit_reference', btrim(p_bank_credit_reference),
      'evidence_reference', btrim(p_evidence_reference),
      'credited_amount', p_credited_amount,
      'credited_at', p_credited_at
    )
  );

  return v_order.id;
end;
$function$;

revoke all on function public.admin_reconcile_disputed_p2p_order(uuid, text, numeric, timestamptz, text, text) from public, anon;
grant execute on function public.admin_reconcile_disputed_p2p_order(uuid, text, numeric, timestamptz, text, text) to authenticated;

create or replace function public.resolve_p2p_dispute(
  p_dispute_id uuid,
  p_resolution text,
  p_resolution_note text default null,
  p_refund_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $function$
declare
  v_admin uuid := auth.uid();
  v_dispute p2p_disputes%rowtype;
  v_order p2p_orders%rowtype;
  v_intent payment_intents%rowtype;
begin
  if v_admin is null or not (public.is_root_admin(v_admin) or public.has_role(v_admin,'admin'::public.app_role)) then
    raise exception 'ADMIN_REQUIRED';
  end if;

  if p_resolution not in ('buyer','beneficiary') then
    raise exception 'INVALID_RESOLUTION';
  end if;

  if nullif(trim(p_resolution_note),'') is null or length(trim(p_resolution_note)) > 2000 then
    raise exception 'RESOLUTION_NOTE_REQUIRED';
  end if;

  select * into v_dispute
  from p2p_disputes
  where id=p_dispute_id
  for update;

  if not found then raise exception 'DISPUTE_NOT_FOUND'; end if;
  if v_dispute.status not in ('open','under_review') then raise exception 'DISPUTE_ALREADY_RESOLVED'; end if;

  select * into v_order from p2p_orders where id=v_dispute.p2p_order_id for update;
  if not found then raise exception 'P2P_ORDER_NOT_FOUND'; end if;
  if v_order.status <> 'disputed' then raise exception 'INVALID_P2P_STATUS'; end if;

  if v_order.payment_intent_id is null then raise exception 'PAYMENT_NOT_FOUND'; end if;
  select * into v_intent from payment_intents where id=v_order.payment_intent_id for update;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;

  if p_resolution='beneficiary' then
    if v_order.bank_reconciled_by is null
      or v_order.bank_reconciled_at is null
      or nullif(btrim(v_order.bank_credit_reference), '') is null
      or nullif(btrim(v_order.bank_evidence_reference), '') is null
      or v_order.bank_credited_amount is distinct from v_order.amount
      or v_order.bank_credited_at is null
      or v_intent.status <> 'succeeded' then
      raise exception 'BANK_RECONCILIATION_REQUIRED_BEFORE_DISPUTE_RELEASE';
    end if;

    update payment_intents
      set status='succeeded', succeeded_at=coalesce(succeeded_at,now()), completed_at=coalesce(completed_at,now()), updated_at=now()
      where id=v_intent.id and status='succeeded';

    update payment_attempts
      set status='succeeded', completed_at=coalesce(completed_at,now()), updated_at=now()
      where payment_intent_id=v_intent.id and attempt_number=1;

    update pre_orders
      set payment_status='paid', updated_at=now()
      where id=v_order.pre_order_id and payment_status <> 'paid';

    update p2p_orders
      set status='completed', completed_at=now(), beneficiary_note=coalesce(p_resolution_note,beneficiary_note), updated_at=now()
      where id=v_order.id and status='disputed';

    update p2p_beneficiaries
      set completed_count=completed_count+1, updated_at=now()
      where id=v_order.beneficiary_id;

    update p2p_reputation
      set completed_count=completed_count+1, score=least(100,score+1), updated_at=now()
      where beneficiary_id=v_order.beneficiary_id;

    update p2p_disputes
      set status='resolved_beneficiary', resolution_note=trim(p_resolution_note), resolved_by=v_admin, resolved_at=now(), updated_at=now()
      where id=v_dispute.id;

  else
    if nullif(trim(p_refund_reference),'') is null or length(trim(p_refund_reference)) > 255 then
      raise exception 'REFUND_REFERENCE_REQUIRED';
    end if;
    if v_intent.status not in ('processing','succeeded') then raise exception 'PAYMENT_NOT_REFUNDABLE'; end if;

    update payment_intents
      set status='refunded',
          refunded_amount=v_intent.amount,
          provider_reference=trim(p_refund_reference),
          provider_payload=coalesce(provider_payload,'{}'::jsonb)||jsonb_build_object('dispute_refund',true,'refunded_at',now()),
          updated_at=now()
      where id=v_intent.id;

    update payment_attempts
      set status='failed', failure_code='DISPUTE_REFUNDED', failure_message='Pagamento reembolsado após resolução da disputa', updated_at=now()
      where payment_intent_id=v_intent.id and attempt_number=1;

    update pre_orders
      set payment_status='refunded', updated_at=now()
      where id=v_order.pre_order_id;

    update p2p_orders
      set status='refunded', cancelled_at=coalesce(cancelled_at,now()), updated_at=now()
      where id=v_order.id;

    update p2p_disputes
      set status='resolved_buyer', resolution_note=trim(p_resolution_note), resolved_by=v_admin, resolved_at=now(), updated_at=now()
      where id=v_dispute.id;
  end if;

  insert into p2p_transaction_events(p2p_order_id,event_type,from_status,to_status,actor_id,metadata)
  values(
    v_order.id,
    'p2p.dispute.resolved',
    'disputed',
    case when p_resolution='buyer' then 'refunded' else 'completed' end,
    v_admin,
    jsonb_build_object('dispute_id',v_dispute.id,'resolution',p_resolution,'has_refund_reference',p_resolution='buyer','bank_reconciled',p_resolution='beneficiary')
  );

  return v_order.id;
end;
$function$;

revoke all on function public.resolve_p2p_dispute(uuid, text, text, text) from public, anon;
grant execute on function public.resolve_p2p_dispute(uuid, text, text, text) to authenticated;

commit;
