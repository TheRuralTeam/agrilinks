BEGIN;

-- Manual P2P cannot represent safeguarded or bank-confirmed funds.
ALTER TABLE public.p2p_manual_bank_configuration
  DROP CONSTRAINT IF EXISTS p2p_manual_bank_live_gate_closed_check,
  ADD CONSTRAINT p2p_manual_bank_live_gate_closed_check
    CHECK (enabled IS FALSE);

CREATE OR REPLACE FUNCTION public.admin_configure_p2p_manual_bank(
  p_enabled boolean,
  p_compliance_policy_reference text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED';
  END IF;
  IF p_enabled IS TRUE THEN
    RAISE EXCEPTION 'P2P_LIVE_GATE_LOCKED_CUSTODY_PROVIDER_REQUIRED';
  END IF;
  IF p_compliance_policy_reference IS NOT NULL
    AND length(btrim(p_compliance_policy_reference)) > 255 THEN
    RAISE EXCEPTION 'COMPLIANCE_POLICY_REFERENCE_TOO_LONG';
  END IF;

  INSERT INTO public.p2p_manual_bank_configuration (
    singleton, enabled, compliance_policy_reference, updated_by, updated_at
  ) VALUES (
    true, false, nullif(btrim(p_compliance_policy_reference), ''),
    auth.uid(), now()
  )
  ON CONFLICT (singleton) DO UPDATE
  SET enabled = false,
    compliance_policy_reference = EXCLUDED.compliance_policy_reference,
    updated_by = EXCLUDED.updated_by,
    updated_at = EXCLUDED.updated_at;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_configure_p2p_manual_bank(boolean, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_configure_p2p_manual_bank(boolean, text)
  TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
