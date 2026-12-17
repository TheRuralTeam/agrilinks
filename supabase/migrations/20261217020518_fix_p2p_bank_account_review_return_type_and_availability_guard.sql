BEGIN;

CREATE OR REPLACE FUNCTION public.admin_list_pending_p2p_bank_accounts()
RETURNS TABLE (
  account_id uuid,
  beneficiary_id uuid,
  user_id uuid,
  legal_name text,
  account_holder text,
  account_identifier text,
  currency text,
  max_amount numeric,
  submitted_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    account.id,
    beneficiary.id,
    beneficiary.user_id,
    application.legal_name::text,
    account.account_holder::text,
    account.account_identifier::text,
    account.currency::text,
    account.max_amount,
    account.created_at
  FROM public.p2p_beneficiary_accounts AS account
  JOIN public.p2p_beneficiaries AS beneficiary
    ON beneficiary.id = account.beneficiary_id
  JOIN public.p2p_beneficiary_applications AS application
    ON application.id = beneficiary.application_id
  WHERE account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.active IS FALSE
    AND account.verified_at IS NULL
  ORDER BY account.created_at ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_list_pending_p2p_bank_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_pending_p2p_bank_accounts() TO authenticated;

CREATE OR REPLACE FUNCTION public.set_p2p_beneficiary_availability(p_status text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('online', 'busy', 'offline') THEN
    RAISE EXCEPTION 'INVALID_AVAILABILITY' USING ERRCODE = '22023';
  END IF;

  UPDATE public.p2p_beneficiaries
  SET availability_status = p_status,
      updated_at = now()
  WHERE user_id = v_user_id
    AND status = 'active';

  -- A non-active or not-yet-approved candidate is a valid business
  -- state, not an availability update. Do not activate or mutate the account.
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_p2p_beneficiary_availability(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_p2p_beneficiary_availability(text) TO authenticated;

COMMIT;
