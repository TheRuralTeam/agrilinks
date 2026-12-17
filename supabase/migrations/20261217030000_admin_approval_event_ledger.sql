-- Shared append-only audit ledger for administrative decisions.
-- This migration records domain decisions without replacing domain-specific
-- validation, custody, KYC, bank reconciliation or activation rules.
BEGIN;

CREATE TABLE IF NOT EXISTS private.admin_approval_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  stage text NOT NULL DEFAULT 'initial',
  previous_state text,
  new_state text NOT NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason text,
  evidence_reference text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  source_table text NOT NULL,
  CONSTRAINT admin_approval_events_stage_check
    CHECK (stage IN ('initial','second_review','resubmission','suspension','revocation'))
);

CREATE INDEX IF NOT EXISTS admin_approval_events_entity_time_idx
  ON private.admin_approval_events(entity_type, entity_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS admin_approval_events_actor_time_idx
  ON private.admin_approval_events(actor_id, occurred_at DESC);

ALTER TABLE private.admin_approval_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.admin_approval_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON private.admin_approval_events TO postgres, service_role;

CREATE OR REPLACE FUNCTION private.prevent_admin_approval_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'ADMIN_APPROVAL_EVENT_IS_APPEND_ONLY' USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION private.prevent_admin_approval_event_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_admin_approval_events_no_update_delete ON private.admin_approval_events;
CREATE TRIGGER trg_admin_approval_events_no_update_delete
BEFORE UPDATE OR DELETE ON private.admin_approval_events
FOR EACH ROW EXECUTE FUNCTION private.prevent_admin_approval_event_mutation();

DROP TRIGGER IF EXISTS trg_admin_approval_events_no_truncate ON private.admin_approval_events;
CREATE TRIGGER trg_admin_approval_events_no_truncate
BEFORE TRUNCATE ON private.admin_approval_events
FOR EACH STATEMENT EXECUTE FUNCTION private.prevent_admin_approval_event_mutation();

CREATE OR REPLACE FUNCTION private.capture_admin_approval_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_old jsonb := to_jsonb(OLD);
  v_new jsonb := to_jsonb(NEW);
  v_entity_id uuid;
  v_actor_id uuid;
  v_old_state text;
  v_new_state text;
  v_reason text;
  v_evidence text;
  v_entity_type text;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;

  v_entity_id := coalesce(
    nullif(v_new->>'id','')::uuid,
    nullif(v_new->>'driver_id','')::uuid,
    nullif(v_new->>'recipient_id','')::uuid
  );

  IF v_entity_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_entity_type := CASE TG_TABLE_NAME
    WHEN 'products' THEN 'product'
    WHEN 'driver_licenses' THEN 'driver_license'
    WHEN 'driver_vehicles' THEN 'driver_vehicle'
    WHEN 'p2p_beneficiary_applications' THEN 'p2p_application'
    WHEN 'p2p_beneficiary_accounts' THEN 'p2p_bank_account'
    WHEN 'marketplace_payout_beneficiaries' THEN 'payout_beneficiary'
    WHEN 'payment_authorized_recipients' THEN 'payment_recipient'
    WHEN 'sourcing_supplier_leads' THEN 'sourcing_supplier'
    ELSE NULL
  END;

  IF v_entity_type IS NULL THEN
    RETURN NEW;
  END IF;

  v_old_state := coalesce(v_old->>'status', v_old->>'verification_status', v_old->>'custody_review_status');
  v_new_state := coalesce(v_new->>'status', v_new->>'verification_status', v_new->>'custody_review_status');

  IF TG_TABLE_NAME = 'p2p_beneficiary_accounts'
     AND v_old->>'verified_at' IS DISTINCT FROM v_new->>'verified_at' THEN
    v_old_state := CASE WHEN (v_old->>'verified_at') IS NULL THEN 'pending' ELSE 'verified' END;
    v_new_state := CASE WHEN (v_new->>'verified_at') IS NULL THEN 'pending' ELSE 'verified' END;
  END IF;

  IF TG_TABLE_NAME = 'payment_authorized_recipients'
     AND v_old->>'verified_at' IS DISTINCT FROM v_new->>'verified_at'
     AND v_old_state IS NOT DISTINCT FROM v_new_state THEN
    v_old_state := CASE WHEN (v_old->>'verified_at') IS NULL THEN 'unverified' ELSE 'verified' END;
    v_new_state := CASE WHEN (v_new->>'verified_at') IS NULL THEN 'unverified' ELSE 'verified' END;
  END IF;

  IF v_old_state IS NOT DISTINCT FROM v_new_state
     AND v_old->>'reviewed_at' IS NOT DISTINCT FROM v_new->>'reviewed_at'
     AND v_old->>'verified_at' IS NOT DISTINCT FROM v_new->>'verified_at' THEN
    RETURN NEW;
  END IF;

  v_actor_id := coalesce(
    nullif(v_new->>'reviewed_by','')::uuid,
    nullif(v_new->>'verified_by','')::uuid,
    nullif(v_new->>'custody_reviewed_by','')::uuid,
    nullif(v_new->>'verified_by','')::uuid,
    auth.uid()
  );

  v_reason := coalesce(
    nullif(v_new->>'review_notes',''),
    nullif(v_new->>'rejection_reason',''),
    nullif(v_new->>'verification_notes',''),
    nullif(v_new->>'custody_review_note','')
  );

  v_evidence := coalesce(
    nullif(v_new->>'verification_reference',''),
    nullif(v_new->>'custody_review_reference','')
  );

  INSERT INTO private.admin_approval_events(
    entity_type, entity_id, previous_state, new_state, actor_id,
    reason, evidence_reference, source_table
  ) VALUES (
    v_entity_type, v_entity_id, v_old_state, coalesce(v_new_state,'updated'),
    v_actor_id, v_reason, v_evidence, TG_TABLE_NAME
  );

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.capture_admin_approval_event() FROM PUBLIC, anon, authenticated;

DO $triggers$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'products',
    'driver_licenses',
    'driver_vehicles',
    'p2p_beneficiary_applications',
    'p2p_beneficiary_accounts',
    'marketplace_payout_beneficiaries',
    'payment_authorized_recipients',
    'sourcing_supplier_leads'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_capture_admin_approval_event ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_capture_admin_approval_event AFTER UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.capture_admin_approval_event()',
      v_table
    );
  END LOOP;
END;
$triggers$;

CREATE OR REPLACE FUNCTION public.admin_list_approval_events(
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 100
)
RETURNS TABLE(
  id uuid,
  entity_type text,
  entity_id uuid,
  stage text,
  previous_state text,
  new_state text,
  actor_id uuid,
  actor_name text,
  reason text,
  evidence_reference text,
  occurred_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.is_agrilink_admin()
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'ADMIN_APPROVAL_HISTORY_ACCESS_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT e.id, e.entity_type, e.entity_id, e.stage, e.previous_state,
         e.new_state, e.actor_id, u.full_name::text, e.reason,
         e.evidence_reference, e.occurred_at
  FROM private.admin_approval_events e
  LEFT JOIN public.users u ON u.id = e.actor_id
  WHERE (p_entity_type IS NULL OR e.entity_type = p_entity_type)
    AND (p_entity_id IS NULL OR e.entity_id = p_entity_id)
  ORDER BY e.occurred_at DESC, e.id DESC
  LIMIT greatest(1, least(coalesce(p_limit,100),500));
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_list_approval_events(text,uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_approval_events(text,uuid,integer) TO authenticated;

COMMENT ON TABLE private.admin_approval_events IS
  'Append-only cross-domain audit trail. Domain RPCs remain authoritative for approval and operational eligibility.';

COMMIT;
