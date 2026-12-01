-- Restore the freight quote approval contract consumed by the buyer UI.
-- Enforce the agreed price at every payment-intent boundary and sync successful
-- provider payments back to pre_orders. Legacy orders-only checkout fails closed.
BEGIN;

ALTER TABLE public.payment_providers
  ADD COLUMN IF NOT EXISTS platform_destination_verified boolean NOT NULL DEFAULT false;

ALTER TABLE public.freight_loads
  ADD COLUMN IF NOT EXISTS buyer_quote_approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS supplier_quote_approved boolean NOT NULL DEFAULT true;

UPDATE public.freight_loads
SET buyer_quote_approved = (driver_quote_status = 'approved'),
    supplier_quote_approved = true;

ALTER TABLE public.freight_loads
  ALTER COLUMN supplier_quote_approved SET DEFAULT true;

CREATE OR REPLACE FUNCTION public.normalize_freight_quote_approval_flags()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.supplier_quote_approved := true;
  NEW.buyer_quote_approved := (NEW.driver_quote_status = 'approved');
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.normalize_freight_quote_approval_flags()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_normalize_freight_quote_approval_flags
  ON public.freight_loads;

CREATE TRIGGER trg_normalize_freight_quote_approval_flags
  BEFORE INSERT OR UPDATE OF driver_quote_status, buyer_quote_approved, supplier_quote_approved
  ON public.freight_loads
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_freight_quote_approval_flags();


CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.approved_freight_quote_amount(p_pre_order_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT fl.driver_offered_price
  FROM public.freight_loads AS fl
  WHERE fl.pre_order_id = p_pre_order_id
    AND fl.driver_quote_status = 'approved'
    AND fl.buyer_quote_approved IS TRUE
    AND fl.supplier_quote_approved IS TRUE
    AND fl.driver_offered_price IS NOT NULL
    AND fl.driver_offered_price > 0
  ORDER BY fl.created_at DESC
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION private.approved_freight_quote_amount(uuid)
  FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION public.get_marketplace_checkout_summary(p_pre_order_id uuid)
 RETURNS TABLE(pre_order_id uuid, product_total numeric, freight_total numeric, total numeric, currency text, payment_ready boolean, reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.pre_orders%rowtype;
  v_freight numeric := 0;
  v_provider_ready boolean := false;
  v_recipient_ready boolean := false;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  select * into v_order from public.pre_orders
  where id=p_pre_order_id and user_id=auth.uid();
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode='P0002'; end if;

  if v_order.status <> 'accepted' then
    return query select v_order.id,v_order.total_price,0::numeric,v_order.total_price,
      'AOA'::text,false,'WAITING_SELLER_ACCEPTANCE'::text;
    return;
  end if;
  if coalesce(v_order.payment_status,'unpaid') <> 'unpaid' then
    return query select v_order.id,v_order.total_price,0::numeric,v_order.total_price,
      'AOA'::text,false,'ORDER_PAYMENT_NOT_UNPAID'::text;
    return;
  end if;

  v_freight := private.approved_freight_quote_amount(v_order.id);
  if v_freight is null or v_freight <= 0 then
    return query select v_order.id,v_order.total_price,0::numeric,v_order.total_price,
      'AOA'::text,false,'WAITING_FREIGHT_QUOTE'::text;
    return;
  end if;

  -- No production PSP adapter is registered in the deployed Edge Functions yet.
  -- Only a verified manual recipient can make this checkout ready.
  v_provider_ready := false;

  select exists(
    select 1 from public.payment_authorized_recipients r
    where r.active=true and r.verified_at is not null and r.archived_at is null
      and r.currency = 'AOA'
      and (r.max_amount is null or r.max_amount>=v_order.total_price+v_freight)
      and exists (
        select 1 from public.payment_providers pp
        where pp.id='agrilink_authorized_recipient'
          and pp.enabled=true
          and coalesce(pp.test_mode,false)=false
          and pp.platform_destination_verified=true
      )
  ) into v_recipient_ready;

  return query select v_order.id,v_order.total_price,v_freight,
    v_order.total_price+v_freight,'AOA'::text,
    (v_freight>0 and (v_provider_ready or v_recipient_ready)),
    case when v_freight<=0 then 'WAITING_FREIGHT_QUOTE'
      when not v_provider_ready and not v_recipient_ready then 'WAITING_PAYMENT_PROVIDER'
      else 'READY' end;
end;
$function$;


CREATE OR REPLACE FUNCTION public.get_marketplace_payment_recipients(p_pre_order_id uuid)
 RETURNS TABLE(id uuid, display_name text, channel text, bank_name text, account_identifier text, account_holder text, instructions text, currency text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.pre_orders%rowtype;
  v_total numeric;
  v_freight numeric;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode='42501';
  end if;

  select po.*
    into v_order
  from public.pre_orders as po
  where po.id = p_pre_order_id
    and po.user_id = auth.uid();

  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode='P0002';
  end if;

  if v_order.status <> 'accepted'
    or coalesce(v_order.payment_status,'unpaid') <> 'unpaid' then
    return;
  end if;

  if not exists (
    select 1 from public.payment_providers pp
    where pp.id='agrilink_authorized_recipient'
      and pp.enabled=true
      and coalesce(pp.test_mode,false)=false
      and pp.platform_destination_verified=true
  ) then
    return;
  end if;

  v_freight := private.approved_freight_quote_amount(v_order.id);
  if v_freight is null or v_freight <= 0 then
    return;
  end if;
  v_total := v_order.total_price + v_freight;

  return query
  select r.id,r.display_name,r.channel,r.bank_name,
         r.account_identifier,r.account_holder,r.instructions,r.currency
  from public.payment_authorized_recipients as r
  where r.active = true
    and r.verified_at is not null
    and r.archived_at is null
    and r.currency = 'AOA'
    and (r.max_amount is null or r.max_amount >= v_total)
  order by r.sort_order,r.display_name;
end;
$function$;


CREATE OR REPLACE FUNCTION public.create_authorized_recipient_payment_intent(p_pre_order_id uuid, p_recipient_id uuid, p_idempotency_key uuid)
 RETURNS TABLE(intent_id uuid, pre_order_id uuid, amount numeric, currency text, status text, recipient_id uuid, recipient_name text, account_identifier text, channel text, bank_name text, account_holder text, instructions text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.pre_orders%rowtype;
  v_freight numeric := 0;
  v_total numeric;
  v_rec public.payment_authorized_recipients%rowtype;
  v_intent public.payment_intents%rowtype;
  v_snapshot jsonb;
  v_freight_snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  if p_pre_order_id is null or p_recipient_id is null or p_idempotency_key is null then
    raise exception 'INVALID_PAYMENT_REQUEST' using errcode='22023';
  end if;

  select * into v_order from public.pre_orders
  where id=p_pre_order_id and user_id=auth.uid() for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode='P0002'; end if;
  if v_order.status <> 'accepted' then raise exception 'CHECKOUT_NOT_READY' using errcode='22023'; end if;
  if coalesce(v_order.payment_status,'unpaid') <> 'unpaid' then
    raise exception 'ORDER_PAYMENT_NOT_UNPAID' using errcode='22023';
  end if;

  if not exists (
    select 1 from public.payment_providers pp
    where pp.id='agrilink_authorized_recipient'
      and pp.enabled=true
      and coalesce(pp.test_mode,false)=false
      and pp.platform_destination_verified=true
  ) then
    raise exception 'PLATFORM_DESTINATION_NOT_VERIFIED' using errcode='22023';
  end if;

  v_freight := private.approved_freight_quote_amount(v_order.id);
  if v_freight is null or v_freight <= 0 then
    raise exception 'FREIGHT_QUOTE_NOT_APPROVED' using errcode='22023';
  end if;
  v_total := v_order.total_price + v_freight;

  select jsonb_build_object(
    'freight_load_id',fl.id,
    'driver_id',fl.driver_id,
    'driver_offered_price',fl.driver_offered_price,
    'currency',fl.currency,
    'approved_at',fl.updated_at
  )
  into v_freight_snapshot
  from public.freight_loads fl
  where fl.pre_order_id=v_order.id
    and fl.driver_quote_status='approved'
    and fl.buyer_quote_approved is true
    and fl.supplier_quote_approved is true
  order by fl.created_at desc
  limit 1;

  select * into v_intent from public.payment_intents
  where user_id=auth.uid() and idempotency_key=p_idempotency_key for update;
  if found then
    if v_intent.pre_order_id is distinct from p_pre_order_id
      or v_intent.provider_id is distinct from 'agrilink_authorized_recipient'
      or v_intent.purpose is distinct from 'order_payment'
      or v_intent.amount is distinct from v_total
      or v_intent.provider_payload->>'recipient_id' is distinct from p_recipient_id::text
      or v_intent.provider_payload->'freight_snapshot' is distinct from v_freight_snapshot then
      raise exception 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' using errcode='22023';
    end if;
    v_snapshot := coalesce(v_intent.provider_payload->'recipient_snapshot','{}'::jsonb);
    if v_snapshot = '{}'::jsonb then
      select * into v_rec from public.payment_authorized_recipients where id=p_recipient_id;
      v_snapshot := jsonb_build_object(
        'display_name',coalesce(v_rec.display_name,v_intent.provider_payload->>'recipient_name',''),
        'channel',v_rec.channel,'bank_name',v_rec.bank_name,
        'account_identifier',v_rec.account_identifier,'account_holder',v_rec.account_holder,
        'instructions',v_rec.instructions,'currency',coalesce(v_rec.currency,'AOA')
      );
    end if;
    return query select v_intent.id,v_intent.pre_order_id,v_intent.amount,
      v_intent.currency::text,v_intent.status,p_recipient_id,
      coalesce(v_snapshot->>'display_name',''),
      coalesce(v_snapshot->>'account_identifier',''),
      coalesce(v_snapshot->>'channel','bank_transfer'),
      v_snapshot->>'bank_name',
      coalesce(v_snapshot->>'account_holder',''),
      v_snapshot->>'instructions';
    return;
  end if;

  if exists(select 1 from public.payment_intents pi
    where pi.pre_order_id=p_pre_order_id and pi.status in ('created','pending','processing')) then
    raise exception 'PAYMENT_INTENT_ALREADY_EXISTS' using errcode='23505';
  end if;

  select * into v_rec from public.payment_authorized_recipients
  where id=p_recipient_id and active=true and verified_at is not null and archived_at is null
    and currency='AOA'
    and (max_amount is null or max_amount>=v_total)
  for update;
  if not found then raise exception 'PAYMENT_RECIPIENT_UNAVAILABLE' using errcode='22023'; end if;

  v_snapshot := jsonb_build_object(
    'recipient_id',v_rec.id,'display_name',v_rec.display_name,'channel',v_rec.channel,
    'bank_name',v_rec.bank_name,'account_identifier',v_rec.account_identifier,
    'account_holder',v_rec.account_holder,'instructions',v_rec.instructions,
    'currency',v_rec.currency,'captured_at',now()
  );

  insert into public.payment_intents(
    user_id,provider_id,idempotency_key,amount,currency,status,purpose,
    description,provider_payload,refunded_amount,pre_order_id
  ) values (
    auth.uid(),'agrilink_authorized_recipient',p_idempotency_key,v_total,'AOA',
    'pending','order_payment','Pagamento AgriLink por beneficiário oficial',
    jsonb_build_object('recipient_id',v_rec.id,'recipient_name',v_rec.display_name,
      'recipient_snapshot',v_snapshot,
      'freight_snapshot',v_freight_snapshot),0,p_pre_order_id
  ) returning * into v_intent;

  insert into public.payment_attempts(
    payment_intent_id,provider_id,attempt_number,status,request_payload,response_payload
  ) values (
    v_intent.id,'agrilink_authorized_recipient',1,'pending',
    jsonb_build_object('recipient_id',v_rec.id,'recipient_snapshot',v_snapshot,
      'freight_snapshot',v_freight_snapshot),
    '{}'::jsonb
  );

  return query select v_intent.id,v_intent.pre_order_id,v_intent.amount,
    v_intent.currency::text,v_intent.status,v_rec.id,v_rec.display_name,
    v_rec.account_identifier,v_rec.channel,v_rec.bank_name,v_rec.account_holder,v_rec.instructions;
end;
$function$;


CREATE OR REPLACE FUNCTION public.submit_authorized_recipient_payment_proof(p_intent_id uuid, p_transfer_reference text, p_note text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_intent public.payment_intents%rowtype;
  v_pre_order public.pre_orders%rowtype;
  v_freight numeric := 0;
  v_expected_amount numeric;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;

  select * into v_intent
  from public.payment_intents
  where id=p_intent_id and user_id=auth.uid()
  for update;

  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if v_intent.provider_id <> 'agrilink_authorized_recipient'
     or v_intent.status <> 'pending' then
    raise exception 'PAYMENT_NOT_ELIGIBLE';
  end if;

  if v_intent.expires_at is not null and v_intent.expires_at <= now() then
    update public.payment_intents
    set status='expired', failure_code='PAYMENT_EXPIRED', updated_at=now()
    where id=v_intent.id and status not in ('succeeded','refunded');
    update public.payment_attempts
    set status='expired', updated_at=now()
    where payment_intent_id=v_intent.id and attempt_number=1;
    return false;
  end if;

  if p_transfer_reference is null
     or length(trim(p_transfer_reference)) not between 3 and 255 then
    raise exception 'TRANSFER_REFERENCE_REQUIRED';
  end if;

  if v_intent.pre_order_id is not null then
    select * into v_pre_order
    from public.pre_orders
    where id=v_intent.pre_order_id and user_id=v_intent.user_id
    for update;

    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_pre_order.status <> 'accepted' then raise exception 'ORDER_NOT_PAYABLE'; end if;

    v_freight := private.approved_freight_quote_amount(v_pre_order.id);
    if v_freight is null or v_freight <= 0 then
      raise exception 'FREIGHT_QUOTE_NOT_APPROVED';
    end if;
    if (v_intent.provider_payload->'freight_snapshot'->>'driver_offered_price')::numeric
      is distinct from v_freight then
      raise exception 'FREIGHT_QUOTE_SNAPSHOT_MISMATCH';
    end if;

    v_expected_amount := v_pre_order.total_price + v_freight;

    if v_pre_order.total_price is null or v_expected_amount <> v_intent.amount then
      raise exception 'PAYMENT_AMOUNT_MISMATCH';
    end if;
  end if;

  update public.payment_intents
  set provider_reference=trim(p_transfer_reference),
      status='processing',
      provider_payload=coalesce(provider_payload,'{}'::jsonb)
        || jsonb_build_object(
          'payer_note',left(coalesce(p_note,''),500),
          'proof_submitted_at',now()
        ),
      updated_at=now()
  where id=v_intent.id;

  update public.payment_attempts
  set status='processing',
      provider_reference=trim(p_transfer_reference),
      request_payload=coalesce(request_payload,'{}'::jsonb)
        || jsonb_build_object(
          'transfer_reference',trim(p_transfer_reference),
          'payer_note',left(coalesce(p_note,''),500)
        ),
      updated_at=now()
  where payment_intent_id=v_intent.id and attempt_number=1;

  return true;
end
$function$;


CREATE OR REPLACE FUNCTION public.verify_authorized_recipient_payment(p_intent_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_intent public.payment_intents%rowtype;
  v_pre_order public.pre_orders%rowtype;
  v_freight numeric := 0;
  v_expected_amount numeric;
begin
  if auth.uid() is null or not public.has_role(auth.uid(),'admin') then
    raise exception 'ADMIN_REQUIRED';
  end if;

  select * into v_intent from public.payment_intents where id=p_intent_id for update;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;

  if v_intent.provider_id <> 'agrilink_authorized_recipient'
     or v_intent.status <> 'processing'
     or nullif(trim(v_intent.provider_reference),'') is null then
    raise exception 'PAYMENT_NOT_READY_FOR_VERIFICATION';
  end if;

  if v_intent.pre_order_id is null then raise exception 'ORDER_NOT_FOUND'; end if;

  select * into v_pre_order
  from public.pre_orders
  where id=v_intent.pre_order_id and user_id=v_intent.user_id
  for update;

  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_pre_order.status <> 'accepted' then raise exception 'ORDER_NOT_PAYABLE'; end if;

  v_freight := private.approved_freight_quote_amount(v_pre_order.id);
  if v_freight is null or v_freight <= 0 then
    raise exception 'FREIGHT_QUOTE_NOT_APPROVED';
  end if;
  if (v_intent.provider_payload->'freight_snapshot'->>'driver_offered_price')::numeric
    is distinct from v_freight then
    raise exception 'FREIGHT_QUOTE_SNAPSHOT_MISMATCH';
  end if;

  v_expected_amount := v_pre_order.total_price + v_freight;

  if v_pre_order.total_price is null or v_expected_amount <> v_intent.amount then
    raise exception 'PAYMENT_AMOUNT_MISMATCH';
  end if;

  update public.payment_intents
  set status='succeeded',completed_at=now(),succeeded_at=now(),updated_at=now()
  where id=v_intent.id;

  update public.payment_attempts
  set status='succeeded',
      response_payload=coalesce(response_payload,'{}'::jsonb)
        || jsonb_build_object('verified_by',auth.uid(),'verified_at',now()),
      completed_at=now(),updated_at=now()
  where payment_intent_id=v_intent.id and attempt_number=1;

  update public.pre_orders
  set payment_status='paid',updated_at=now()
  where id=v_pre_order.id and user_id=v_intent.user_id and status='accepted';

  if not found then raise exception 'ORDER_NOT_PAYABLE'; end if;
  return true;
end
$function$;


CREATE OR REPLACE FUNCTION public.guard_order_payment_until_freight_agreed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.pre_orders%rowtype;
  v_freight numeric;
  v_expected numeric;
BEGIN
  IF NEW.purpose IS DISTINCT FROM 'order_payment'
    OR NEW.status NOT IN ('created','pending','processing','succeeded') THEN
    RETURN NEW;
  END IF;

  IF NEW.pre_order_id IS NULL THEN
    RAISE EXCEPTION 'PRE_ORDER_REQUIRED_FOR_MARKETPLACE_PAYMENT'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.provider_id IS DISTINCT FROM 'agrilink_authorized_recipient' THEN
    RAISE EXCEPTION 'PAYMENT_PROVIDER_ADAPTER_UNAVAILABLE'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.payment_providers pp
    WHERE pp.id='agrilink_authorized_recipient'
      AND pp.enabled=true
      AND coalesce(pp.test_mode,false)=false
      AND pp.platform_destination_verified=true
  ) THEN
    RAISE EXCEPTION 'PLATFORM_DESTINATION_NOT_VERIFIED'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order
  FROM public.pre_orders
  WHERE id = NEW.pre_order_id
    AND user_id = NEW.user_id
  FOR UPDATE;

  IF NOT FOUND OR v_order.status <> 'accepted'
    OR coalesce(v_order.payment_status,'unpaid') <> 'unpaid' THEN
    RAISE EXCEPTION 'CHECKOUT_NOT_READY' USING ERRCODE = '22023';
  END IF;

  v_freight := private.approved_freight_quote_amount(NEW.pre_order_id);
  IF v_freight IS NULL OR v_freight <= 0 THEN
    RAISE EXCEPTION 'FREIGHT_QUOTE_NOT_APPROVED' USING ERRCODE = '22023';
  END IF;

  v_expected := v_order.total_price + v_freight;
  IF NEW.amount IS DISTINCT FROM v_expected OR NEW.currency <> 'AOA' THEN
    RAISE EXCEPTION 'PAYMENT_AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_order_payment_until_freight_agreed()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_order_payment_until_freight_agreed
  ON public.payment_intents;

CREATE TRIGGER trg_guard_order_payment_until_freight_agreed
  BEFORE INSERT OR UPDATE OF purpose, pre_order_id, order_id, status
  ON public.payment_intents
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_order_payment_until_freight_agreed();

CREATE OR REPLACE FUNCTION public.sync_pre_order_payment_status_from_intent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.purpose = 'order_payment'
    AND NEW.pre_order_id IS NOT NULL
    AND NEW.status = 'succeeded'
    AND OLD.status IS DISTINCT FROM NEW.status THEN

    UPDATE public.pre_orders
    SET payment_status = 'paid',
        updated_at = now()
    WHERE id = NEW.pre_order_id
      AND user_id = NEW.user_id
      AND status = 'accepted'
      AND coalesce(payment_status,'unpaid') <> 'paid';

    IF NOT FOUND AND NOT EXISTS (
      SELECT 1 FROM public.pre_orders
      WHERE id = NEW.pre_order_id
        AND user_id = NEW.user_id
        AND payment_status = 'paid'
    ) THEN
      RAISE EXCEPTION 'PRE_ORDER_PAYMENT_SYNC_FAILED';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_pre_order_payment_status_from_intent()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_pre_order_payment_status_from_intent
  ON public.payment_intents;

CREATE TRIGGER trg_sync_pre_order_payment_status_from_intent
  AFTER UPDATE OF status ON public.payment_intents
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_pre_order_payment_status_from_intent();



-- Re-enable the hybrid manual-verification path, but only behind the verified
-- AgriLink platform destination and active/verified recipient checks above.
REVOKE ALL ON FUNCTION public.get_marketplace_payment_recipients(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_authorized_recipient_payment_intent(uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_authorized_recipient_payment_proof(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_authorized_recipient_payment(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_marketplace_payment_recipients(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_authorized_recipient_payment_intent(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_authorized_recipient_payment_proof(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_authorized_recipient_payment(uuid) TO authenticated;

COMMIT;
