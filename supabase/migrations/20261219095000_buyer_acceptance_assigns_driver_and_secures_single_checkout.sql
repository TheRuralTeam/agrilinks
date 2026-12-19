-- Buyer acceptance of a freight quote is the final assignment decision.
-- The checkout is opened only after the selected driver and vehicle are validated.
CREATE OR REPLACE FUNCTION public.select_freight_proposal(p_proposal_id uuid)
RETURNS TABLE(id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  actor_id uuid := auth.uid();
  proposal_row public.freight_load_proposals%rowtype;
  load_row public.freight_loads%rowtype;
BEGIN
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING errcode = '42501';
  END IF;

  SELECT fp.* INTO proposal_row
  FROM public.freight_load_proposals fp
  WHERE fp.id = p_proposal_id
  FOR UPDATE;

  IF NOT FOUND OR proposal_row.buyer_id IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'Only the buyer can select this freight proposal' USING errcode = '42501';
  END IF;

  SELECT fl.* INTO load_row
  FROM public.freight_loads fl
  WHERE fl.id = proposal_row.freight_load_id
  FOR UPDATE;

  IF NOT FOUND
     OR load_row.status::text NOT IN ('open','available','agendado')
     OR load_row.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'Freight load is no longer available' USING errcode = '40001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.pre_orders po
    WHERE po.id = proposal_row.pre_order_id
      AND po.user_id = actor_id
      AND po.status = 'accepted'
      AND coalesce(po.payment_status,'unpaid') = 'unpaid'
  ) THEN
    RAISE EXCEPTION 'The order is not eligible for freight proposals' USING errcode = '40001';
  END IF;

  IF proposal_row.status NOT IN ('pending','selected') THEN
    RAISE EXCEPTION 'This proposal can no longer be selected' USING errcode = '40001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.driver_vehicles v
    WHERE v.id = proposal_row.vehicle_id
      AND v.driver_id = proposal_row.driver_id
      AND v.is_active
      AND v.verification_status = 'approved'
      AND v.capacity_kg >= load_row.weight_kg
      AND v.brakes_ok
      AND v.tires_ok
      AND v.lights_ok
      AND v.body_condition <> 'needs_attention'
      AND v.maintenance_valid_until >= current_date
      AND v.inspection_valid_until >= current_date
      AND v.insurance_valid_until >= current_date
  ) THEN
    RAISE EXCEPTION 'The proposed vehicle is no longer eligible' USING errcode = '40001';
  END IF;

  UPDATE public.freight_load_proposals fp
  SET status = 'superseded', updated_at = now()
  WHERE fp.freight_load_id = proposal_row.freight_load_id
    AND fp.id <> proposal_row.id
    AND fp.status IN ('pending','selected');

  UPDATE public.freight_load_proposals fp
  SET status = 'approved',
      selected_at = coalesce(fp.selected_at, now()),
      supplier_responded_at = coalesce(fp.supplier_responded_at, now()),
      updated_at = now()
  WHERE fp.id = proposal_row.id;

  UPDATE public.freight_loads fl
  SET driver_id = proposal_row.driver_id,
      vehicle_id = proposal_row.vehicle_id,
      driver_vehicle_id = proposal_row.vehicle_id,
      offered_price = proposal_row.price,
      driver_offered_price = proposal_row.price,
      driver_price_method = proposal_row.price_method,
      driver_quote_status = 'approved',
      buyer_quote_approved = true,
      supplier_quote_approved = true,
      currency = proposal_row.currency,
      status = 'accepted',
      accepted_at = coalesce(fl.accepted_at, now())
  WHERE fl.id = proposal_row.freight_load_id
    AND fl.driver_id IS NULL
    AND fl.status::text IN ('open','available','agendado');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Freight load was assigned to another driver' USING errcode = '40001';
  END IF;

  INSERT INTO public.freight_load_proposal_events
    (proposal_id,freight_load_id,actor_id,event_type,revision,metadata)
  VALUES
    (proposal_row.id,proposal_row.freight_load_id,actor_id,'selected',
     proposal_row.revision,jsonb_build_object('price',proposal_row.price,'assignment_confirmed',true));

  INSERT INTO public.freight_load_events(freight_load_id,actor_id,event_type)
  VALUES(proposal_row.freight_load_id,actor_id,'accepted');

  RETURN QUERY SELECT proposal_row.id,'approved'::text;
END;
$function$;

-- Enforce the same recipient custody/authorization checks at intent creation.
CREATE OR REPLACE FUNCTION public.create_authorized_recipient_payment_intent(
  p_pre_order_id uuid,
  p_recipient_id uuid,
  p_idempotency_key uuid
)
RETURNS TABLE(
  intent_id uuid, pre_order_id uuid, amount numeric, currency text, status text,
  recipient_id uuid, recipient_name text, account_identifier text, channel text,
  bank_name text, account_holder text, instructions text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_rec public.payment_authorized_recipients%rowtype;
  v_intent public.payment_intents%rowtype;
  v_supplier_commission_rate numeric(4,2);
  v_freight_commission_rate numeric(4,2);
  v_supplier_id uuid;
  v_product numeric(15,2);
  v_freight numeric(15,2);
  v_total numeric(15,2);
  v_supplier_fee numeric(15,2);
  v_freight_fee numeric(15,2);
  v_intent_id uuid := gen_random_uuid();
  v_snapshot jsonb;
  v_recipient_snapshot jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING errcode = '42501'; END IF;
  IF p_pre_order_id IS NULL OR p_recipient_id IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_REQUEST' USING errcode = '22023';
  END IF;

  SELECT * INTO v_order
  FROM public.pre_orders
  WHERE id = p_pre_order_id AND user_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING errcode = 'P0002'; END IF;

  SELECT * INTO v_intent
  FROM public.payment_intents
  WHERE user_id = auth.uid() AND idempotency_key = p_idempotency_key
  FOR UPDATE;
  IF FOUND THEN
    IF v_intent.pre_order_id IS DISTINCT FROM p_pre_order_id
       OR v_intent.provider_id IS DISTINCT FROM 'agrilink_authorized_recipient'
       OR v_intent.purpose IS DISTINCT FROM 'order_payment'
       OR v_intent.financial_snapshot IS NULL
       OR v_intent.financial_snapshot->>'recipient_id' IS DISTINCT FROM p_recipient_id::text THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' USING errcode = '22023';
    END IF;
    v_recipient_snapshot := v_intent.financial_snapshot->'recipient_snapshot';
    RETURN QUERY SELECT v_intent.id,v_intent.pre_order_id,v_intent.amount,
      v_intent.currency::text,v_intent.status,p_recipient_id,
      v_recipient_snapshot->>'display_name',v_recipient_snapshot->>'account_identifier',
      v_recipient_snapshot->>'channel',v_recipient_snapshot->>'bank_name',
      v_recipient_snapshot->>'account_holder',v_recipient_snapshot->>'instructions';
    RETURN;
  END IF;

  IF v_order.status <> 'accepted' OR coalesce(v_order.payment_status,'unpaid') <> 'unpaid' THEN
    RAISE EXCEPTION 'CHECKOUT_NOT_READY' USING errcode = '22023';
  END IF;

  SELECT * INTO v_intent
  FROM public.payment_intents pi
  WHERE pi.pre_order_id = p_pre_order_id
    AND pi.user_id = auth.uid()
    AND pi.provider_id = 'agrilink_authorized_recipient'
    AND pi.purpose = 'order_payment'
    AND pi.status IN ('created','pending','processing')
  ORDER BY pi.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_intent.financial_snapshot IS NULL
       OR v_intent.financial_snapshot->>'recipient_id' IS DISTINCT FROM p_recipient_id::text THEN
      RAISE EXCEPTION 'PAYMENT_INTENT_ALREADY_EXISTS' USING errcode = '23505';
    END IF;
    v_recipient_snapshot := v_intent.financial_snapshot->'recipient_snapshot';
    RETURN QUERY SELECT v_intent.id,v_intent.pre_order_id,v_intent.amount,
      v_intent.currency::text,v_intent.status,p_recipient_id,
      v_recipient_snapshot->>'display_name',v_recipient_snapshot->>'account_identifier',
      v_recipient_snapshot->>'channel',v_recipient_snapshot->>'bank_name',
      v_recipient_snapshot->>'account_holder',v_recipient_snapshot->>'instructions';
    RETURN;
  END IF;

  SELECT * INTO v_load
  FROM public.freight_loads
  WHERE pre_order_id = p_pre_order_id
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND OR v_load.driver_id IS NULL
     OR v_load.driver_quote_status IS DISTINCT FROM 'approved'
     OR v_load.buyer_quote_approved IS DISTINCT FROM true
     OR v_load.supplier_quote_approved IS DISTINCT FROM true
     OR v_load.driver_offered_price IS NULL OR v_load.driver_offered_price <= 0 THEN
    RAISE EXCEPTION 'APPROVED_FREIGHT_QUOTE_REQUIRED' USING errcode = '22023';
  END IF;

  SELECT supplier_commission_rate,freight_commission_rate
  INTO v_supplier_commission_rate,v_freight_commission_rate
  FROM public.marketplace_commission_settings
  WHERE singleton IS TRUE
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FINANCIAL_TERMS_REQUIRED' USING errcode = '22023'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.marketplace_payment_terms terms
    WHERE terms.pre_order_id = v_order.id
      AND terms.supplier_commission_rate = v_supplier_commission_rate
      AND terms.freight_commission_rate = v_freight_commission_rate
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_TERMS_REQUIRED' USING errcode = '22023';
  END IF;

  SELECT p.user_id INTO v_supplier_id
  FROM public.products p WHERE p.id = v_order.product_id;
  IF v_supplier_id IS NULL OR v_supplier_id = auth.uid() THEN
    RAISE EXCEPTION 'VALID_SUPPLIER_NOT_FOUND' USING errcode = '23514';
  END IF;

  v_product := round(v_order.total_price,2);
  v_freight := round(v_load.driver_offered_price,2);
  v_total := v_product + v_freight;
  v_supplier_fee := round(v_product * v_supplier_commission_rate / 100,2);
  v_freight_fee := round(v_freight * v_freight_commission_rate / 100,2);

  IF v_product <= 0 OR v_freight <= 0 OR v_total <= 0
     OR v_supplier_fee >= v_product OR v_freight_fee >= v_freight THEN
    RAISE EXCEPTION 'INVALID_FINANCIAL_TOTALS' USING errcode = '22023';
  END IF;

  SELECT * INTO v_rec
  FROM public.payment_authorized_recipients r
  WHERE r.id = p_recipient_id
    AND r.active IS TRUE
    AND r.verified_at IS NOT NULL
    AND r.archived_at IS NULL
    AND r.custody_model IN ('agrilink_account','licensed_partner')
    AND r.custody_verified_at IS NOT NULL
    AND r.custody_created_by IS NOT NULL
    AND r.custody_verified_by IS NOT NULL
    AND r.custody_verified_by IS DISTINCT FROM r.custody_created_by
    AND nullif(btrim(r.custody_owner_legal_name),'') IS NOT NULL
    AND nullif(btrim(r.custody_authorization_reference),'') IS NOT NULL
    AND (r.custody_model <> 'licensed_partner'
      OR nullif(btrim(r.custody_partner_name),'') IS NOT NULL)
    AND (r.max_amount IS NULL OR r.max_amount >= v_total)
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_RECIPIENT_UNAVAILABLE' USING errcode = '22023'; END IF;

  v_recipient_snapshot := jsonb_build_object(
    'recipient_id',v_rec.id,'display_name',v_rec.display_name,'channel',v_rec.channel,
    'bank_name',v_rec.bank_name,'account_identifier',v_rec.account_identifier,
    'account_holder',v_rec.account_holder,'instructions',v_rec.instructions,
    'currency',v_rec.currency,'captured_at',now()
  );
  v_snapshot := jsonb_build_object(
    'payment_intent_id',v_intent_id,'pre_order_id',v_order.id,'buyer_id',auth.uid(),
    'product_id',v_order.product_id,'supplier_id',v_supplier_id,
    'freight_load_id',v_load.id,'driver_id',v_load.driver_id,
    'product_gross',v_product,'freight_gross',v_freight,'total_amount',v_total,
    'currency','AOA','supplier_commission_rate',v_supplier_commission_rate,
    'supplier_commission_amount',v_supplier_fee,'supplier_net_amount',v_product-v_supplier_fee,
    'freight_commission_rate',v_freight_commission_rate,
    'freight_commission_amount',v_freight_fee,'driver_net_amount',v_freight-v_freight_fee,
    'platform_fee_amount',v_supplier_fee+v_freight_fee,
    'recipient_id',v_rec.id,'recipient_snapshot',v_recipient_snapshot,'captured_at',now()
  );

  INSERT INTO public.payment_intents(
    id,user_id,provider_id,idempotency_key,amount,currency,status,purpose,description,
    provider_payload,financial_snapshot,refunded_amount,pre_order_id
  ) VALUES (
    v_intent_id,auth.uid(),'agrilink_authorized_recipient',p_idempotency_key,
    v_total,'AOA','pending','order_payment',
    'Pagamento único AgriLink — mercadoria e transporte',
    jsonb_build_object('recipient_id',v_rec.id,'recipient_name',v_rec.display_name,
      'recipient_snapshot',v_recipient_snapshot),
    v_snapshot,0,p_pre_order_id
  ) RETURNING * INTO v_intent;

  INSERT INTO public.payment_attempts(
    payment_intent_id,provider_id,attempt_number,status,request_payload,response_payload
  ) VALUES (
    v_intent.id,'agrilink_authorized_recipient',1,'pending',
    jsonb_build_object('recipient_id',v_rec.id,'recipient_snapshot',v_recipient_snapshot),
    '{}'::jsonb
  );

  RETURN QUERY SELECT v_intent.id,v_intent.pre_order_id,v_intent.amount,
    v_intent.currency::text,v_intent.status,v_rec.id,v_rec.display_name,
    v_rec.account_identifier,v_rec.channel,v_rec.bank_name,v_rec.account_holder,v_rec.instructions;
END;
$function$;
