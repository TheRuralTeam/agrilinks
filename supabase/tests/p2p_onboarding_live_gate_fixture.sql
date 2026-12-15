\set ON_ERROR_STOP on
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END
$roles$;

CREATE TABLE public.p2p_manual_bank_configuration (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO public.p2p_manual_bank_configuration(singleton, enabled) VALUES (true, false);

CREATE OR REPLACE FUNCTION public.is_p2p_manual_bank_enabled()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce((SELECT configuration.enabled
    FROM public.p2p_manual_bank_configuration AS configuration
    WHERE configuration.singleton IS TRUE), false);
$$;

CREATE OR REPLACE FUNCTION public.enforce_p2p_beneficiary_compliance_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'active' AND NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_p2p_application_compliance_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM auth.uid()
    OR NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_p2p_beneficiary_application(text,text,text[],text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  RETURN gen_random_uuid();
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $p2p_review$
BEGIN
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  RETURN gen_random_uuid();
END;
$p2p_review$;

CREATE OR REPLACE FUNCTION public.admin_set_p2p_verification_level(uuid,smallint,text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $p2p_level$
BEGIN
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  RETURN true;
END;
$p2p_level$;

CREATE OR REPLACE FUNCTION public.submit_p2p_beneficiary_bank_account(text,text,text,numeric)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  RETURN gen_random_uuid();
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_verify_p2p_bank_account(uuid,text,text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_p2p_order(uuid,text)
RETURNS uuid LANGUAGE sql AS $$ SELECT gen_random_uuid(); $$;

REVOKE ALL ON FUNCTION public.create_p2p_order(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_p2p_beneficiary_application(text,text,text[],text) TO authenticated;
