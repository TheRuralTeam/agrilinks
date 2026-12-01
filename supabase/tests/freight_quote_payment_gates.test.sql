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

BEGIN;

DO $test$
DECLARE
  buyer_id uuid := '10000000-0000-0000-0000-000000000001';
  v_order_id uuid := '20000000-0000-0000-0000-000000000001';
  load_id uuid := '30000000-0000-0000-0000-000000000001';
  summary record;
  recipient_count integer;
  expired_intent_id uuid := '50000000-0000-0000-0000-000000000001';
  expired_result boolean;
  expired_intent_status text;
  expired_attempt_status text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', buyer_id::text, false);

  INSERT INTO public.pre_orders(id,user_id,status,payment_status,total_price)
  VALUES(v_order_id,buyer_id,'accepted','unpaid',100);

  INSERT INTO public.freight_loads(id,pre_order_id,driver_quote_status,driver_offered_price)
  VALUES(load_id,v_order_id,'pending_buyer_approval',50);

  IF (SELECT buyer_quote_approved FROM public.freight_loads WHERE id=load_id) IS TRUE
    OR (SELECT supplier_quote_approved FROM public.freight_loads WHERE id=load_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'pending quote approval flags are incorrect';
  END IF;

  SELECT * INTO summary FROM public.get_marketplace_checkout_summary(v_order_id);
  IF summary.payment_ready IS TRUE OR summary.reason <> 'WAITING_FREIGHT_QUOTE' THEN
    RAISE EXCEPTION 'checkout was exposed before buyer freight approval';
  END IF;

  UPDATE public.freight_loads SET driver_quote_status='approved' WHERE id=load_id;
  IF (SELECT buyer_quote_approved FROM public.freight_loads WHERE id=load_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'buyer approval flag was not synchronized';
  END IF;
  IF private.approved_freight_quote_amount(v_order_id) <> 50 THEN
    RAISE EXCEPTION 'approved freight amount resolver returned the wrong amount';
  END IF;

  SELECT * INTO summary FROM public.get_marketplace_checkout_summary(v_order_id);
  IF summary.payment_ready IS TRUE OR summary.reason <> 'WAITING_PAYMENT_PROVIDER' THEN
    RAISE EXCEPTION 'checkout must remain blocked until a live provider adapter exists';
  END IF;

  SELECT count(*) INTO recipient_count
  FROM public.get_marketplace_payment_recipients(v_order_id);
  IF recipient_count <> 0 THEN
    RAISE EXCEPTION 'manual recipients must not be exposed before a live provider adapter';
  END IF;

  IF NOT has_function_privilege('authenticated','public.get_marketplace_payment_recipients(uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.create_authorized_recipient_payment_intent(uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.submit_authorized_recipient_payment_proof(uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'payment recipient discovery or manual payment RPC privileges are incorrect';
  END IF;

  BEGIN
    INSERT INTO public.payment_intents(user_id,provider_id,idempotency_key,amount,currency,status,purpose,pre_order_id)
    VALUES(buyer_id,'unitel_money',gen_random_uuid(),150,'AOA','pending','order_payment',v_order_id);
    RAISE EXCEPTION 'payment intent was accepted without a live provider adapter';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'payment intent was accepted without a live provider adapter' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%PAYMENT_PROVIDER_ADAPTER_UNAVAILABLE%' THEN RAISE; END IF;
  END;

  BEGIN
    INSERT INTO public.payment_intents(user_id,provider_id,idempotency_key,amount,currency,status,purpose)
    VALUES(buyer_id,'multicaixa_reference',gen_random_uuid(),150,'AOA','created','order_payment');
    RAISE EXCEPTION 'legacy orders-only payment path was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'legacy orders-only payment path was accepted' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%PRE_ORDER_REQUIRED_FOR_MARKETPLACE_PAYMENT%' THEN RAISE; END IF;
  END;

  -- The following is an isolated trigger test only: bypass the live-provider
  -- guard to emulate a trusted adapter callback and verify the DB sync trigger.
  ALTER TABLE public.payment_intents DISABLE TRIGGER trg_guard_order_payment_until_freight_agreed;
  INSERT INTO public.payment_intents(
    user_id,provider_id,idempotency_key,amount,currency,status,purpose,pre_order_id
  ) VALUES (
    buyer_id,'unitel_money',gen_random_uuid(),150,'AOA','processing','order_payment',v_order_id
  );
  ALTER TABLE public.payment_intents ENABLE TRIGGER trg_guard_order_payment_until_freight_agreed;
  ALTER TABLE public.payment_intents DISABLE TRIGGER trg_guard_order_payment_until_freight_agreed;
  UPDATE public.payment_intents
  SET status='succeeded'
  WHERE user_id=buyer_id AND pre_order_id=v_order_id AND status='processing';
  ALTER TABLE public.payment_intents ENABLE TRIGGER trg_guard_order_payment_until_freight_agreed;

  IF (SELECT payment_status FROM public.pre_orders WHERE id=v_order_id) <> 'paid' THEN
    RAISE EXCEPTION 'trusted provider success did not synchronize pre_order payment_status';
  END IF;

  -- Expired manual proof handling is retained defensively, although the RPC is
  -- revoked until a production payment adapter is approved.
  ALTER TABLE public.payment_intents DISABLE TRIGGER trg_guard_order_payment_until_freight_agreed;
  INSERT INTO public.payment_intents(
    id,user_id,provider_id,idempotency_key,amount,currency,status,purpose,pre_order_id,
    expires_at,provider_payload
  ) VALUES (
    expired_intent_id,buyer_id,'agrilink_authorized_recipient',gen_random_uuid(),
    150,'AOA','pending','order_payment',v_order_id,now()-interval '1 minute',
    jsonb_build_object('freight_snapshot',jsonb_build_object('driver_offered_price',50))
  );
  ALTER TABLE public.payment_intents ENABLE TRIGGER trg_guard_order_payment_until_freight_agreed;
  INSERT INTO public.payment_attempts(payment_intent_id,provider_id,attempt_number,status)
  VALUES(expired_intent_id,'agrilink_authorized_recipient',1,'pending');

  expired_result := public.submit_authorized_recipient_payment_proof(expired_intent_id,'TRF-EXPIRED',NULL);
  SELECT status INTO expired_intent_status FROM public.payment_intents WHERE id=expired_intent_id;
  SELECT status INTO expired_attempt_status FROM public.payment_attempts WHERE payment_intent_id=expired_intent_id;
  IF expired_result IS DISTINCT FROM false
    OR expired_intent_status IS DISTINCT FROM 'expired'
    OR expired_attempt_status IS DISTINCT FROM 'expired' THEN
    RAISE EXCEPTION 'expired proof mismatch: result %, intent %, attempt %, auth %',
      expired_result, expired_intent_status, expired_attempt_status, auth.uid();
  END IF;
END;
$test$;

ROLLBACK;
