create or replace function public.get_payment_reconciliation_receipt(p_payment_intent_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_buyer_name text;
  v_pre_order_id uuid;
  v_product_owner uuid;
begin
  select r.* into v_reconciliation
  from public.authorized_payment_reconciliations r
  where r.payment_intent_id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_RECONCILIATION_NOT_FOUND' using errcode='P0002'; end if;
  select pi.* into v_intent from public.payment_intents pi where pi.id=p_payment_intent_id;
  if not found then raise exception 'PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  select po.id,pr.user_id into v_pre_order_id,v_product_owner
  from public.pre_orders po left join public.products pr on pr.id=po.product_id
  where po.id=v_intent.pre_order_id;

  if not (
    v_reconciliation.buyer_id=auth.uid()
    or v_reconciliation.reviewer_id=auth.uid()
    or v_product_owner=auth.uid()
    or public.is_agrilink_admin()
    or public.can_view_agri_finance()
  ) then
    raise exception 'FINANCIAL_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;

  select coalesce(
    nullif(btrim(p.full_name),''),
    nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
    nullif(btrim(u.raw_user_meta_data->>'name'),''),
    nullif(btrim(concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),''),
    nullif(split_part(coalesce(p.email,u.email),'@',1),'')
  ) into v_buyer_name
  from public.users p
  left join auth.users u on u.id=p.id
  where p.id=v_reconciliation.buyer_id;

  if v_buyer_name is null then
    select coalesce(
      nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
      nullif(btrim(u.raw_user_meta_data->>'name'),''),
      nullif(split_part(u.email,'@',1),'')
    ) into v_buyer_name
    from auth.users u where u.id=v_reconciliation.buyer_id;
  end if;

  v_snapshot := coalesce(v_intent.financial_snapshot->'recipient_snapshot','{}'::jsonb);
  v_result := jsonb_build_object(
    'receipt_type','payment_reconciliation',
    'reconciliation_id',v_reconciliation.id,
    'payment_intent_id',v_intent.id,
    'buyer_id',v_reconciliation.buyer_id,
    'buyer_name',coalesce(v_buyer_name,'Comprador'),
    'reviewer_id',v_reconciliation.reviewer_id,
    'buyer_transfer_reference',v_reconciliation.buyer_transfer_reference,
    'bank_credit_reference',v_reconciliation.bank_credit_reference,
    'amount',v_reconciliation.credited_amount,
    'currency',v_reconciliation.currency::text,
    'recipient_id',v_reconciliation.recipient_id,
    'credited_at',v_reconciliation.credited_at,
    'evidence_reference',v_reconciliation.evidence_reference,
    'reviewer_note',case when v_reconciliation.reviewer_id=auth.uid() or public.is_agrilink_admin() or public.can_view_agri_finance() then v_reconciliation.reviewer_note else null end,
    'reconciled_at',v_reconciliation.reconciled_at,
    'payment_status',v_intent.status,
    'purpose',v_intent.purpose,
    'pre_order_id',v_intent.pre_order_id,
    'recipient_snapshot',v_snapshot
  );
  return v_result;
end;
$$;
revoke all on function public.get_payment_reconciliation_receipt(uuid) from public,anon;
grant execute on function public.get_payment_reconciliation_receipt(uuid) to authenticated;