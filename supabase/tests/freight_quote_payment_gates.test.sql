\set ON_ERROR_STOP on

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END;
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT p_user_id IS NOT NULL AND p_role = 'admin';
$$;

CREATE TABLE public.pre_orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  status text NOT NULL,
  payment_status text NOT NULL DEFAULT 'unpaid',
  total_price numeric NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.freight_loads (
  id uuid PRIMARY KEY,
  pre_order_id uuid NOT NULL,
  driver_id uuid,
  driver_quote_status text NOT NULL DEFAULT 'not_offered',
  driver_offered_price numeric,
  currency text NOT NULL DEFAULT 'AOA',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payment_providers (
  id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  test_mode boolean NOT NULL DEFAULT true
);

CREATE TABLE public.payment_authorized_recipients (
  id uuid PRIMARY KEY,
  display_name text NOT NULL,
  channel text NOT NULL,
  bank_name text,
  account_identifier text NOT NULL,
  account_holder text,
  instructions text,
  currency text NOT NULL DEFAULT 'AOA',
  active boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  archived_at timestamptz,
  max_amount numeric,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE public.payment_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  wallet_id uuid,
  provider_id text NOT NULL,
  idempotency_key uuid NOT NULL,
  provider_reference text,
  amount numeric NOT NULL,
  currency text NOT NULL,
  status text NOT NULL,
  purpose text NOT NULL,
  pre_order_id uuid,
  order_id uuid,
  expires_at timestamptz,
  provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_code text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  succeeded_at timestamptz,
  description text,
  refunded_amount numeric NOT NULL DEFAULT 0
);

CREATE TABLE public.payment_attempts (
  payment_intent_id uuid NOT NULL,
  provider_id text NOT NULL,
  attempt_number integer NOT NULL,
  status text NOT NULL,
  request_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider_reference text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY(payment_intent_id,attempt_number),
  CHECK (status IN ('created','pending','processing','succeeded','failed','cancelled','expired'))
);

\i supabase/migrations/20261201150000_restore_freight_quote_approval_and_payment_gates.sql

-- The isolated fixture has no registered PSP adapter; only a verified manual
-- recipient may make checkout ready.
BEGIN;

DO $test$
DECLARE
  buyer_id uuid := '10000000-0000-0000-0000-000000000001';
  admin_id uuid := '10000000-0000-0000-0000-000000000002';
  order_id uuid := '20000000-0000-0000-0000-000000000001';
  load_id uuid := '30000000-0000-0000-0000-000000000001';
  recipient_id uuid := '40000000-0000-0000-0000-000000000001';
  intent_id uuid;
  summary record;
  recipient_count integer;
  expired_intent_id uuid := '50000000-0000-0000-0000-000000000001';
  expired_order_id uuid := '20000000-0000-0000-0000-000000000002';
  expired_load_id uuid := '30000000-0000-0000-0000-000000000002';
  expired_result boolean;
  webhook_order_id uuid := '20000000-0000-0000-0000-000000000003';
  webhook_load_id uuid := '30000000-0000-0000-0000-000000000003';
  webhook_intent_id uuid := '50000000-0000-0000-0000-000000000003';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', buyer_id::text, false);

  INSERT INTO public.pre_orders(id,user_id,status,payment_status,total_price)
  VALUES(order_id,buyer_id,'accepted','unpaid',100);

  INSERT INTO public.freight_loads(id,pre_order_id,driver_quote_status,driver_offered_price)
  VALUES(load_id,order_id,'pending_buyer_approval',50);

  IF (SELECT buyer_quote_approved FROM public.freight_loads WHERE id=load_id) IS TRUE
    OR (SELECT supplier_quote_approved FROM public.freight_loads WHERE id=load_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'pending quote approval flags are incorrect';
  END IF;

  SELECT * INTO summary FROM public.get_marketplace_checkout_summary(order_id);
  IF summary.payment_ready IS TRUE OR summary.reason <> 'WAITING_FREIGHT_QUOTE' THEN
    RAISE EXCEPTION 'checkout was exposed before buyer freight approval';
  END IF;

  INSERT INTO public.payment_providers(id,enabled,test_mode,platform_destination_verified)
  VALUES('agrilink_authorized_recipient',true,false,true);

  BEGIN
    INSERT INTO public.payment_intents(user_id,provider_id,idempotency_key,amount,currency,status,purpose,pre_order_id)
    VALUES(buyer_id,'agrilink_authorized_recipient',gen_random_uuid(),150,'AOA','pending','order_payment',order_id);
    RAISE EXCEPTION 'unapproved freight payment intent was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'unapproved freight payment intent was accepted' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%FREIGHT_QUOTE_NOT_APPROVED%' THEN RAISE; END IF;
  END;

  UPDATE public.freight_loads SET driver_quote_status='approved' WHERE id=load_id;
  IF (SELECT buyer_quote_approved FROM public.freight_loads WHERE id=load_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'buyer approval flag was not synchronized';
  END IF;
  IF private.approved_freight_quote_amount(order_id) <> 50 THEN
    RAISE EXCEPTION 'approved freight amount resolver returned the wrong amount';
  END IF;

  INSERT INTO public.payment_authorized_recipients(
    id,display_name,channel,bank_name,account_identifier,account_holder,currency,
    active,verified_at,max_amount
  ) VALUES (
    recipient_id,'AgriLink Test','bank_transfer','BIC','TEST-001','AgriLink','AOA',
    true,now(),1000
  );

  BEGIN
    INSERT INTO public.payment_intents(user_id,provider_id,idempotency_key,amount,currency,status,purpose,pre_order_id)
    VALUES(buyer_id,'unitel_money',gen_random_uuid(),150,'AOA','pending','order_payment',order_id);
    RAISE EXCEPTION 'unregistered PSP payment was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'unregistered PSP payment was accepted' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%PAYMENT_PROVIDER_ADAPTER_UNAVAILABLE%' THEN RAISE; END IF;
  END;

  SELECT * INTO summary FROM public.get_marketplace_checkout_summary(order_id);
  IF summary.payment_ready IS DISTINCT FROM true OR summary.freight_total <> 50 OR summary.total <> 150 THEN
    RAISE EXCEPTION 'checkout summary does not use the buyer-approved driver price';
  END IF;

  SELECT count(*) INTO recipient_count
  FROM public.get_marketplace_payment_recipients(order_id);
  IF recipient_count <> 1 THEN
    RAISE EXCEPTION 'verified recipient was not exposed after freight approval';
  END IF;

  SELECT r.intent_id INTO intent_id
  FROM public.create_authorized_recipient_payment_intent(
    order_id,recipient_id,'60000000-0000-0000-0000-000000000001'
  ) AS r;

  IF (SELECT amount FROM public.payment_intents WHERE id=intent_id) <> 150
    OR (SELECT provider_payload->'freight_snapshot'->>'driver_offered_price'
        FROM public.payment_intents WHERE id=intent_id) <> '50' THEN
    RAISE EXCEPTION 'manual payment intent did not freeze the approved freight quote';
  END IF;

  IF public.submit_authorized_recipient_payment_proof(intent_id,'TRF-12345','test proof') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'valid payment proof was not accepted';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', admin_id::text, false);
  IF public.verify_authorized_recipient_payment(intent_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'admin payment verification did not succeed';
  END IF;
  IF (SELECT payment_status FROM public.pre_orders WHERE id=order_id) <> 'paid' THEN
    RAISE EXCEPTION 'successful payment did not update pre_order payment_status';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', buyer_id::text, false);
  INSERT INTO public.pre_orders(id,user_id,status,payment_status,total_price)
  VALUES(expired_order_id,buyer_id,'accepted','unpaid',100);
  INSERT INTO public.freight_loads(id,pre_order_id,driver_quote_status,driver_offered_price)
  VALUES(expired_load_id,expired_order_id,'approved',50);
  INSERT INTO public.payment_intents(
    id,user_id,provider_id,idempotency_key,amount,currency,status,purpose,pre_order_id,
    expires_at,provider_payload
  ) VALUES (
    expired_intent_id,buyer_id,'agrilink_authorized_recipient',gen_random_uuid(),
    150,'AOA','pending','order_payment',expired_order_id,now()-interval '1 minute',
    jsonb_build_object('freight_snapshot',jsonb_build_object('driver_offered_price',50))
  );
  INSERT INTO public.payment_attempts(payment_intent_id,provider_id,attempt_number,status)
  VALUES(expired_intent_id,'agrilink_authorized_recipient',1,'pending');

  expired_result := public.submit_authorized_recipient_payment_proof(expired_intent_id,'TRF-EXPIRED',NULL);
  IF expired_result IS DISTINCT FROM false
    OR (SELECT status FROM public.payment_intents WHERE id=expired_intent_id) <> 'expired'
    OR (SELECT status FROM public.payment_attempts WHERE payment_intent_id=expired_intent_id) <> 'expired' THEN
    RAISE EXCEPTION 'expired payment proof did not persist its terminal state';
  END IF;

  INSERT INTO public.pre_orders(id,user_id,status,payment_status,total_price)
  VALUES(webhook_order_id,buyer_id,'accepted','unpaid',100);
  INSERT INTO public.freight_loads(id,pre_order_id,driver_quote_status,driver_offered_price)
  VALUES(webhook_load_id,webhook_order_id,'approved',50);
  INSERT INTO public.payment_intents(
    id,user_id,provider_id,idempotency_key,amount,currency,status,purpose,pre_order_id,
    provider_payload
  ) VALUES (
    webhook_intent_id,buyer_id,'agrilink_authorized_recipient',gen_random_uuid(),
    150,'AOA','processing','order_payment',webhook_order_id,
    jsonb_build_object('freight_snapshot',jsonb_build_object('driver_offered_price',50))
  );
  UPDATE public.payment_intents SET status='succeeded' WHERE id=webhook_intent_id;
  IF (SELECT payment_status FROM public.pre_orders WHERE id=webhook_order_id) <> 'paid' THEN
    RAISE EXCEPTION 'provider success did not synchronize pre_order payment_status';
  END IF;

  BEGIN
    INSERT INTO public.payment_intents(user_id,provider_id,idempotency_key,amount,currency,status,purpose)
    VALUES(buyer_id,'unitel_money',gen_random_uuid(),150,'AOA','created','order_payment');
    RAISE EXCEPTION 'legacy orders-only payment path was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'legacy orders-only payment path was accepted' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%PRE_ORDER_REQUIRED_FOR_MARKETPLACE_PAYMENT%' THEN RAISE; END IF;
  END;
END;
$test$;

ROLLBACK;
