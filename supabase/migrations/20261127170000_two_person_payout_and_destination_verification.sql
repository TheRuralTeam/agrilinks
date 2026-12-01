-- Enforce independent review for AgriLink's platform destination and payout beneficiaries.
-- A different authorized administrator must verify the destination/beneficiary,
-- and a payout must not be released by the same person who verified its beneficiary.
BEGIN;

ALTER TABLE public.payment_providers
  ADD COLUMN IF NOT EXISTS platform_destination_requested_by uuid REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS platform_destination_verified_by uuid REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS platform_destination_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS platform_destination_verification_note text;

DROP TRIGGER IF EXISTS trg_guard_payment_provider_platform_destination
  ON public.payment_providers;

-- Any legacy "verified" flag without independent reviewer evidence is reset.
UPDATE public.payment_providers
SET platform_destination_verified = false,
    platform_destination_requested_by = NULL,
    platform_destination_verified_by = NULL,
    platform_destination_verified_at = NULL,
    platform_destination_verification_note = NULL
WHERE platform_destination_verified IS TRUE
  AND (
    platform_destination_verified_by IS NULL
    OR platform_destination_verified_at IS NULL
    OR platform_destination_requested_by IS NULL
    OR platform_destination_requested_by = platform_destination_verified_by
  );

CREATE OR REPLACE FUNCTION public.guard_payment_provider_platform_destination()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.platform_destination_verified IS TRUE
    AND OLD.platform_destination_verified IS DISTINCT FROM TRUE THEN
    IF auth.uid() IS NULL OR NOT coalesce(public.is_root_admin(auth.uid()),false) THEN
      RAISE EXCEPTION 'ROOT_ADMIN_REQUIRED_TO_VERIFY_AGRILINK_DESTINATION'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.platform_destination_requested_by IS NULL
      OR NEW.platform_destination_requested_by = auth.uid()
      OR NEW.platform_destination_verified_by IS DISTINCT FROM auth.uid()
      OR NEW.platform_destination_verified_at IS NULL THEN
      RAISE EXCEPTION 'INDEPENDENT_PLATFORM_DESTINATION_REVIEW_REQUIRED'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.platform_destination_verified IS FALSE
    AND OLD.platform_destination_verified IS DISTINCT FROM FALSE THEN
    IF auth.uid() IS NULL OR NOT coalesce(public.is_root_admin(auth.uid()),false) THEN
      RAISE EXCEPTION 'ROOT_ADMIN_REQUIRED_TO_DISABLE_AGRILINK_DESTINATION'
        USING ERRCODE = '42501';
    END IF;
    NEW.platform_destination_verified_by := NULL;
    NEW.platform_destination_verified_at := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_guard_payment_provider_platform_destination
BEFORE UPDATE OF platform_destination_verified
ON public.payment_providers
FOR EACH ROW
EXECUTE FUNCTION public.guard_payment_provider_platform_destination();

REVOKE ALL ON FUNCTION public.guard_payment_provider_platform_destination()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_request_platform_destination_verification(
  p_provider_id text,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_root_admin(auth.uid()),false) THEN
    RAISE EXCEPTION 'ROOT_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  UPDATE public.payment_providers
  SET platform_destination_verified = false,
      platform_destination_requested_by = auth.uid(),
      platform_destination_verified_by = NULL,
      platform_destination_verified_at = NULL,
      platform_destination_verification_note = left(nullif(btrim(p_note),''),1000),
      updated_at = now()
  WHERE id = p_provider_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_PROVIDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_verify_platform_destination(
  p_provider_id text,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_requested_by uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_root_admin(auth.uid()),false) THEN
    RAISE EXCEPTION 'ROOT_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT platform_destination_requested_by
  INTO v_requested_by
  FROM public.payment_providers
  WHERE id = p_provider_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_PROVIDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_requested_by IS NULL OR v_requested_by = auth.uid() THEN
    RAISE EXCEPTION 'INDEPENDENT_PLATFORM_DESTINATION_REVIEW_REQUIRED'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.payment_providers
  SET platform_destination_verified = true,
      platform_destination_verified_by = auth.uid(),
      platform_destination_verified_at = now(),
      platform_destination_verification_note = left(nullif(btrim(p_note),''),1000),
      updated_at = now()
  WHERE id = p_provider_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_request_platform_destination_verification(text,text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_verify_platform_destination(text,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_request_platform_destination_verification(text,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_verify_platform_destination(text,text)
  TO authenticated;

-- Capture who registered a beneficiary, then require a different administrator to verify it.
ALTER TABLE public.marketplace_payout_beneficiaries
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.users(id);

UPDATE public.marketplace_payout_beneficiaries
SET created_by = coalesce(verified_by, user_id)
WHERE created_by IS NULL;

ALTER TABLE public.marketplace_payout_beneficiaries
  ALTER COLUMN created_by SET DEFAULT auth.uid(),
  ALTER COLUMN created_by SET NOT NULL;

GRANT SELECT (created_by, verified_by)
  ON public.marketplace_payout_beneficiaries TO authenticated;

-- Legacy beneficiaries verified by their own creator must be reviewed again.
UPDATE public.marketplace_payout_beneficiaries
SET status = 'pending',
    verified_at = NULL,
    verified_by = NULL,
    rejection_reason = 'Independent re-verification required'
WHERE status = 'verified'
  AND created_by = verified_by;

UPDATE public.marketplace_payouts mp
SET status = 'awaiting_beneficiary_verification',
    updated_at = now()
WHERE mp.beneficiary_id IN (
  SELECT b.id
  FROM public.marketplace_payout_beneficiaries b
  WHERE b.status = 'pending'
);

CREATE OR REPLACE FUNCTION public.guard_marketplace_payout_beneficiary_two_person()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.status = 'verified'
    AND (
      OLD.status IS DISTINCT FROM 'verified'
      OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
    ) THEN
    IF NEW.created_by IS NULL OR NEW.verified_by IS NULL
      OR NEW.created_by = NEW.verified_by
      OR NEW.verified_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'INDEPENDENT_BENEFICIARY_REVIEW_REQUIRED'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_marketplace_payout_beneficiary_two_person
  ON public.marketplace_payout_beneficiaries;

CREATE TRIGGER trg_guard_marketplace_payout_beneficiary_two_person
BEFORE UPDATE OF status, verified_by
ON public.marketplace_payout_beneficiaries
FOR EACH ROW
EXECUTE FUNCTION public.guard_marketplace_payout_beneficiary_two_person();

REVOKE ALL ON FUNCTION public.guard_marketplace_payout_beneficiary_two_person()
  FROM PUBLIC, anon, authenticated;

-- The payout must be released by an administrator other than the beneficiary verifier.
CREATE OR REPLACE FUNCTION public.guard_marketplace_payout_two_person_release()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_verified_by uuid;
  v_beneficiary_user_id uuid;
  v_beneficiary_status text;
BEGIN
  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' THEN
    IF auth.uid() IS NULL OR NEW.paid_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'PAYOUT_ACTOR_MISMATCH' USING ERRCODE = '42501';
    END IF;

    SELECT verified_by, user_id, status
    INTO v_verified_by, v_beneficiary_user_id, v_beneficiary_status
    FROM public.marketplace_payout_beneficiaries
    WHERE id = NEW.beneficiary_id
    FOR UPDATE;

    IF NOT FOUND OR v_beneficiary_status <> 'verified'
      OR v_beneficiary_user_id IS DISTINCT FROM NEW.recipient_user_id THEN
      RAISE EXCEPTION 'VERIFIED_PAYOUT_BENEFICIARY_REQUIRED'
        USING ERRCODE = '23514';
    END IF;

    IF v_verified_by = auth.uid() THEN
      RAISE EXCEPTION 'INDEPENDENT_PAYOUT_RELEASE_REQUIRED'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_marketplace_payout_two_person_release
  ON public.marketplace_payouts;

CREATE TRIGGER trg_guard_marketplace_payout_two_person_release
BEFORE UPDATE OF status
ON public.marketplace_payouts
FOR EACH ROW
EXECUTE FUNCTION public.guard_marketplace_payout_two_person_release();

REVOKE ALL ON FUNCTION public.guard_marketplace_payout_two_person_release()
  FROM PUBLIC, anon, authenticated;

COMMIT;
