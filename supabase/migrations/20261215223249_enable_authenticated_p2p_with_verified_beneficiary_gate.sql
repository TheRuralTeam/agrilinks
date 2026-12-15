-- Enable authenticated P2P manual bank transfer while preserving independent
-- beneficiary onboarding, account verification, and no-match fail-closed behavior.
BEGIN;

ALTER TABLE public.p2p_manual_bank_configuration
  DROP CONSTRAINT IF EXISTS p2p_manual_bank_live_gate_closed_check;
ALTER TABLE public.p2p_manual_bank_configuration
  ADD CONSTRAINT p2p_manual_bank_live_gate_requires_onboarding
  CHECK (enabled IS FALSE OR onboarding_enabled IS TRUE);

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
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_enabled IS TRUE AND NOT public.is_p2p_beneficiary_onboarding_enabled() THEN
    RAISE EXCEPTION 'P2P_ONBOARDING_GATE_REQUIRED';
  END IF;
  IF p_enabled IS TRUE AND nullif(btrim(p_compliance_policy_reference), '') IS NULL THEN
    RAISE EXCEPTION 'COMPLIANCE_POLICY_REFERENCE_REQUIRED';
  END IF;
  IF p_compliance_policy_reference IS NOT NULL
    AND length(btrim(p_compliance_policy_reference)) > 255 THEN
    RAISE EXCEPTION 'COMPLIANCE_POLICY_REFERENCE_TOO_LONG';
  END IF;
  INSERT INTO public.p2p_manual_bank_configuration (
    singleton, enabled, onboarding_enabled, compliance_policy_reference, updated_by, updated_at
  ) VALUES (
    true, coalesce(p_enabled, false), true,
    nullif(btrim(p_compliance_policy_reference), ''), auth.uid(), now()
  )
  ON CONFLICT (singleton) DO UPDATE
  SET enabled = EXCLUDED.enabled,
      onboarding_enabled = true,
      compliance_policy_reference = EXCLUDED.compliance_policy_reference,
      updated_by = EXCLUDED.updated_by,
      updated_at = now();
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_configure_p2p_manual_bank(boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_configure_p2p_manual_bank(boolean,text) TO authenticated;

-- Ensure failed matching rolls back the order and payment intent instead of
-- leaving a buyer with a payment request and no independently verified counterparty.
DO $guard$
DECLARE
  v_definition text;
  v_replacement text;
BEGIN
  v_definition := pg_get_functiondef('public.create_p2p_order(uuid,text)'::regprocedure);
  IF position('P2P_MATCHING_BENEFICIARY_REQUIRED' IN v_definition) = 0 THEN
    v_replacement := replace(
      v_definition,
      '  IF v_count > 0 THEN',
      '  IF v_count = 0 THEN RAISE EXCEPTION ''P2P_MATCHING_BENEFICIARY_REQUIRED''; END IF;' || E'\n' ||
      '  IF v_count > 0 THEN'
    );
    IF v_replacement = v_definition THEN
      RAISE EXCEPTION 'P2P_ORDER_GUARD_INJECTION_POINT_NOT_FOUND';
    END IF;
    EXECUTE v_replacement;
  END IF;
END;
$guard$;

REVOKE ALL ON FUNCTION public.create_p2p_order(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_p2p_order(uuid,text) TO authenticated;

INSERT INTO public.p2p_manual_bank_configuration (
  singleton, enabled, onboarding_enabled, compliance_policy_reference, updated_by, updated_at
) VALUES (
  true, true, true, 'P2P_MANUAL_BANK_TRANSFER_REVIEW_REQUIRED', NULL, now()
)
ON CONFLICT (singleton) DO UPDATE
SET enabled = true,
    onboarding_enabled = true,
    compliance_policy_reference = 'P2P_MANUAL_BANK_TRANSFER_REVIEW_REQUIRED',
    updated_by = NULL,
    updated_at = now();

NOTIFY pgrst, 'reload schema';
COMMIT;