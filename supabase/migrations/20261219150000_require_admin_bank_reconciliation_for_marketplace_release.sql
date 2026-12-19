-- Only an independent AgriLink administrator may attest the bank credit used to release seller/driver allocations.
begin;
CREATE OR REPLACE FUNCTION public.admin_release_marketplace_allocations_after_delivery(p_freight_load_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_load public.freight_loads%rowtype;
  v_intent public.payment_intents%rowtype;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_reviewer_id uuid;
  v_allocation_count integer;
  v_blocked_count integer;
  v_available_count integer;
  v_total numeric(15,2);
  v_released integer;
  v_supplier_count integer;
  v_driver_count integer;
  v_fee_count integer;
  v_supplier_amount numeric(15,2);
  v_driver_allocation_amount numeric(15,2);
  v_platform_fee_amount numeric(15,2);
  v_allocation_mismatch_count integer;
begin
  perform public.assert_payment_admin();

  if p_freight_load_id is null then
    raise exception 'FREIGHT_LOAD_REQUIRED' using errcode = '22023';
  end if;

  select * into v_load
  from public.freight_loads
  where id = p_freight_load_id
  for update;
  if not found then
    raise exception 'FREIGHT_LOAD_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_load.status <> 'delivered'
     or v_load.pre_order_id is null
     or v_load.driver_id is null
     or v_load.buyer_id is null
     or v_load.supplier_id is null
     or v_load.supplier_handover_confirmed_at is null
     or v_load.driver_pickup_confirmed_at is null
     or v_load.driver_delivery_confirmed_at is null
     or v_load.buyer_receipt_confirmed_at is null
     or not exists (
       select 1 from public.freight_delivery_evidence de
       where de.freight_load_id = v_load.id
         and de.driver_id = v_load.driver_id
     ) then
    raise exception 'EVIDENCE_BACKED_BUYER_RECEIPT_REQUIRED' using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.pre_orders po
    where po.id = v_load.pre_order_id
      and po.user_id = v_load.buyer_id
      and po.payment_status = 'paid'
      and po.status in ('accepted','completed')
  ) then
    raise exception 'PAID_LINKED_PRE_ORDER_REQUIRED' using errcode = '23514';
  end if;

  select pi.* into v_intent
  from public.payment_intents pi
  join public.authorized_payment_reconciliations r
    on r.payment_intent_id = pi.id
  where pi.pre_order_id = v_load.pre_order_id
    and pi.user_id = v_load.buyer_id
    and pi.provider_id = 'agrilink_authorized_recipient'
    and pi.provider_reference is not null
    and pi.purpose = 'order_payment'
    and pi.status = 'succeeded'
    and pi.financial_snapshot is not null
    and pi.financial_snapshot->>'freight_load_id' = v_load.id::text
  order by pi.completed_at desc nulls last, pi.created_at desc
  limit 1
  for update of pi;

  if not found then
    raise exception 'INDEPENDENT_BANK_CREDIT_RECONCILIATION_REQUIRED' using errcode = '23514';
  end if;

  select * into v_reconciliation
  from public.authorized_payment_reconciliations
  where payment_intent_id = v_intent.id
  for share;

  if not found
     or v_reconciliation.buyer_id is distinct from v_intent.user_id
     or round(v_reconciliation.credited_amount, 2) is distinct from round(v_intent.amount, 2)
     or v_reconciliation.currency::text is distinct from v_intent.currency::text
     or v_reconciliation.recipient_id::text is distinct from v_intent.financial_snapshot->>'recipient_id'
     or v_reconciliation.buyer_transfer_reference is distinct from v_intent.provider_reference
     or nullif(btrim(v_reconciliation.bank_credit_reference), '') is null
     or v_reconciliation.credited_at is null
     or v_reconciliation.credited_at > now()
     or nullif(btrim(v_reconciliation.evidence_reference), '') is null then
    raise exception 'BANK_CREDIT_RECONCILIATION_DOES_NOT_MATCH_PAYMENT' using errcode = '23514';
  end if;

  v_reviewer_id := v_reconciliation.reviewer_id;

  if v_reviewer_id is null
     or v_reviewer_id = auth.uid()
     or not (
       coalesce(public.is_root_admin(v_reviewer_id), false)
       or coalesce(public.has_role(v_reviewer_id, 'admin'::public.app_role), false)
     ) then
    raise exception 'SEPARATION_OF_DUTIES_REQUIRED_FOR_RELEASE' using errcode = '42501';
  end if;

  if (v_intent.financial_snapshot->>'supplier_id')::uuid is distinct from v_load.supplier_id
     or (v_intent.financial_snapshot->>'driver_id')::uuid is distinct from v_load.driver_id
     or round(v_intent.amount, 2) is distinct from round(
       (v_intent.financial_snapshot->>'product_gross')::numeric
       + (v_intent.financial_snapshot->>'freight_gross')::numeric, 2
     )
     or v_intent.currency::text is distinct from 'AOA' then
    raise exception 'FINANCIAL_SNAPSHOT_DOES_NOT_MATCH_DELIVERY' using errcode = '23514';
  end if;

  select count(*),
         round(coalesce(sum(pa.amount), 0), 2),
         count(*) filter (where pa.status = 'blocked'),
         count(*) filter (where pa.status = 'available'),
         count(*) filter (
           where pa.allocation_type = 'seller'
             and pa.recipient_user_id = (v_intent.financial_snapshot->>'supplier_id')::uuid
         ),
         count(*) filter (
           where pa.allocation_type = 'driver'
             and pa.recipient_user_id = (v_intent.financial_snapshot->>'driver_id')::uuid
         ),
         count(*) filter (where pa.allocation_type = 'platform_fee'),
         round(coalesce(sum(pa.amount) filter (where pa.allocation_type = 'seller'), 0), 2),
         round(coalesce(sum(pa.amount) filter (where pa.allocation_type = 'driver'), 0), 2),
         round(coalesce(sum(pa.amount) filter (where pa.allocation_type = 'platform_fee'), 0), 2),
         count(*) filter (
           where pa.currency::text is distinct from v_intent.currency::text
              or pa.order_id is distinct from v_load.order_id
         )
  into v_allocation_count, v_total, v_blocked_count, v_available_count,
       v_supplier_count, v_driver_count, v_fee_count,
       v_supplier_amount, v_driver_allocation_amount, v_platform_fee_amount,
       v_allocation_mismatch_count
  from public.payment_allocations pa
  where pa.payment_intent_id = v_intent.id
    and pa.metadata->>'freight_load_id' = v_load.id::text;

  if v_allocation_count <> 3
     or v_total <> round(v_intent.amount, 2)
     or v_supplier_count <> 1
     or v_driver_count <> 1
     or v_fee_count <> 1
     or v_supplier_amount <> round((v_intent.financial_snapshot->>'supplier_net_amount')::numeric, 2)
     or v_driver_allocation_amount <> round((v_intent.financial_snapshot->>'driver_net_amount')::numeric, 2)
     or v_platform_fee_amount <> round(
       (v_intent.financial_snapshot->>'supplier_commission_amount')::numeric
       + (v_intent.financial_snapshot->>'freight_commission_amount')::numeric, 2
     )
     or v_allocation_mismatch_count <> 0 then
    raise exception 'RECONCILED_ALLOCATION_SET_INVALID' using errcode = '23514';
  end if;

  -- Idempotent retry after a successful release.
  if v_blocked_count = 0 and v_available_count = 3 then
    return 0;
  end if;

  if v_blocked_count <> 3 or v_available_count <> 0 then
    raise exception 'PARTIAL_ALLOCATION_RELEASE_REQUIRES_REVIEW' using errcode = '23514';
  end if;

  update public.payment_allocations pa
  set status = 'available',
      released_at = coalesce(pa.released_at, now()),
      metadata = pa.metadata || jsonb_build_object(
        'released_by_gate', 'admin_release_after_reconciled_delivery',
        'released_by', auth.uid(),
        'released_at', now(),
        'bank_reconciliation_required', true
      )
  where pa.payment_intent_id = v_intent.id
    and pa.metadata->>'freight_load_id' = v_load.id::text
    and pa.status = 'blocked';

  get diagnostics v_released = row_count;
  if v_released <> 3 then
    raise exception 'ALLOCATION_RELEASE_COUNT_MISMATCH' using errcode = '23514';
  end if;

  perform public.create_freight_settlement_if_ready(v_load.id);

  insert into public.marketplace_payout_audit(payout_id, actor_id, action, metadata)
  select mp.id, auth.uid(), 'payout.released_to_manual_queue',
         jsonb_build_object(
           'freight_load_id', v_load.id,
           'payment_intent_id', v_intent.id,
           'payment_allocation_id', mp.payment_allocation_id,
           'released_at', now(),
           'bank_reconciliation_reviewer_id', v_reviewer_id
         )
  from public.marketplace_payouts mp
  join public.payment_allocations pa on pa.id = mp.payment_allocation_id
  where pa.payment_intent_id = v_intent.id
    and pa.allocation_type in ('seller','driver');

  insert into public.audit_logs(user_id, action, event_type, details)
  values (
    auth.uid(),
    'marketplace.allocations.released',
    'BANK_RECONCILIATION_AND_DELIVERY_GATES_PASSED',
    jsonb_build_object(
      'freight_load_id', v_load.id,
      'pre_order_id', v_load.pre_order_id,
      'payment_intent_id', v_intent.id,
      'released_allocation_count', v_released,
      'bank_reconciliation_reviewer_id', v_reviewer_id
    )
  );

  return v_released;
end;
$function$

commit;
