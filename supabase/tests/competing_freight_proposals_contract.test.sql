-- Structural and privilege contract for competing freight proposals.
-- Runtime assignment remains guarded by trg_enforce_approved_driver_freight_assignment.

DO $contract$
DECLARE
  v_submit text;
  v_select text;
  v_respond text;
  v_buyer_reject text;
  v_config text[];
  v_function regprocedure;
  v_guard text;
  v_trigger_count integer;
BEGIN
  IF to_regclass('public.freight_load_proposals') IS NULL
    OR to_regclass('public.freight_load_proposal_events') IS NULL THEN
    RAISE EXCEPTION 'COMPETING_FREIGHT_PROPOSAL_TABLES_MISSING';
  END IF;

  IF NOT (
    SELECT c.relrowsecurity
    FROM pg_class c
    WHERE c.oid = 'public.freight_load_proposals'::regclass
  ) THEN
    RAISE EXCEPTION 'FREIGHT_PROPOSALS_RLS_NOT_ENABLED';
  END IF;

  IF has_table_privilege('authenticated', 'public.freight_load_proposals', 'INSERT')
    OR has_table_privilege('authenticated', 'public.freight_load_proposals', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.freight_load_proposals', 'DELETE')
    OR has_table_privilege('anon', 'public.freight_load_proposals', 'SELECT')
    OR has_table_privilege('service_role', 'public.freight_load_proposals', 'INSERT')
    OR has_table_privilege('service_role', 'public.freight_load_proposals', 'UPDATE')
    OR has_table_privilege('service_role', 'public.freight_load_proposals', 'DELETE')
    OR has_table_privilege('service_role', 'public.freight_load_proposals', 'SELECT') THEN
    RAISE EXCEPTION 'FREIGHT_PROPOSAL_DIRECT_TABLE_WRITES_OR_ANON_READ_MUST_BE_DENIED';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.freight_load_proposals', 'SELECT') THEN
    RAISE EXCEPTION 'FREIGHT_PROPOSAL_PARTICIPANT_SELECT_GRANT_MISSING';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'freight_load_proposals_one_active_driver_load_uidx'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'freight_load_proposals_one_selected_per_load_uidx'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'freight_load_proposals_one_terminal_assignment_per_load_uidx'
  ) THEN
    RAISE EXCEPTION 'FREIGHT_PROPOSAL_CONCURRENCY_INDEXES_MISSING';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.freight_loads'::regclass
      AND tgname = 'trg_keep_supplier_freight_approval_nonblocking'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'LEGACY_SUPPLIER_AUTO_APPROVAL_TRIGGER_STILL_ACTIVE';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'freight_loads'
      AND column_name = 'supplier_quote_approved'
      AND lower(column_default) LIKE 'true%'
  ) THEN
    RAISE EXCEPTION 'SUPPLIER_APPROVAL_COMPATIBILITY_FLAG_DEFAULT_MUST_BE_TRUE';
  END IF;

  IF to_regprocedure('public.respond_to_freight_quote(uuid,boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'LEGACY_LOAD_LEVEL_FREIGHT_RESPONSE_RPC_STILL_EXISTS';
  END IF;

  IF to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)') IS NULL
    OR to_regprocedure('public.select_freight_proposal(uuid)') IS NULL
    OR to_regprocedure('public.respond_to_freight_proposal(uuid,boolean)') IS NULL
    OR to_regprocedure('public.reject_freight_proposal_by_buyer(uuid)') IS NULL THEN
    RAISE EXCEPTION 'COMPETING_FREIGHT_PROPOSAL_RPC_MISSING';
  END IF;

  IF to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer,uuid,double precision,double precision,double precision,double precision,boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'LEGACY_SINGLE_DRIVER_SUBMIT_RPC_STILL_EXISTS';
  END IF;

  IF to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer)') IS NOT NULL
    OR to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer,uuid,double precision,double precision,double precision,double precision)') IS NOT NULL
    OR to_regprocedure('public.accept_freight_load(uuid)') IS NOT NULL
    OR to_regprocedure('public.accept_freight_load(uuid,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'LEGACY_IMMEDIATE_ASSIGNMENT_RPCS_MUST_BE_REMOVED';
  END IF;

  IF to_regprocedure('public.accept_freight_load(uuid,uuid,boolean)') IS NULL
    OR NOT has_function_privilege('authenticated', 'public.accept_freight_load(uuid,uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'GENERIC_FREIGHT_ACCEPTANCE_RPC_MUST_REMAIN_AVAILABLE';
  END IF;

  IF position('proposal.*' IN lower(pg_get_functiondef('public.get_my_freight_proposals()'::regprocedure))) > 0 THEN
    RAISE EXCEPTION 'LEGACY_FREIGHT_PROPOSAL_RPC_MUST_SELECT_EXPLICIT_RETURN_COLUMNS';
  END IF;

  IF to_regprocedure('public.get_my_freight_proposals()') IS NULL
    OR has_function_privilege('anon', 'public.get_my_freight_proposals()', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.get_my_freight_proposals()', 'EXECUTE')
    OR (SELECT p.prosecdef FROM pg_proc p
        WHERE p.oid = 'public.get_my_freight_proposals()'::regprocedure) THEN
    RAISE EXCEPTION 'AUTHENTICATED_PROPOSAL_READ_RPC_MUST_RELY_ON_RLS';
  END IF;

  IF has_table_privilege('authenticated', 'public.freight_load_proposal_events', 'SELECT')
    OR has_table_privilege('authenticated', 'public.freight_load_proposal_events', 'INSERT')
    OR has_table_privilege('anon', 'public.freight_load_proposal_events', 'SELECT')
    OR has_table_privilege('service_role', 'public.freight_load_proposal_events', 'SELECT')
    OR has_table_privilege('service_role', 'public.freight_load_proposal_events', 'INSERT')
    OR has_table_privilege('service_role', 'public.freight_load_proposal_events', 'UPDATE')
    OR has_table_privilege('service_role', 'public.freight_load_proposal_events', 'DELETE') THEN
    RAISE EXCEPTION 'FREIGHT_PROPOSAL_EVENT_LEDGER_MUST_REMAIN_PRIVATE';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.freight_load_proposal_events'::regclass
      AND tgname = 'trg_freight_proposal_events_append_only'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'FREIGHT_PROPOSAL_EVENT_LEDGER_MUST_BE_APPEND_ONLY';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'freight_load_proposals'
    ) THEN
    RAISE EXCEPTION 'FREIGHT_PROPOSALS_REALTIME_PUBLICATION_MISSING';
  END IF;

  IF has_function_privilege('anon', 'public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.select_freight_proposal(uuid)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.respond_to_freight_proposal(uuid,boolean)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.reject_freight_proposal_by_buyer(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ANON_MUST_NOT_EXECUTE_FREIGHT_PROPOSAL_RPCS';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.select_freight_proposal(uuid)', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.respond_to_freight_proposal(uuid,boolean)', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.reject_freight_proposal_by_buyer(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'AUTHENTICATED_FREIGHT_PROPOSAL_RPC_GRANTS_MISSING';
  END IF;

  v_function := 'public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)'::regprocedure;
  SELECT p.proconfig INTO v_config FROM pg_proc p WHERE p.oid = v_function;
  IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_function)
    OR NOT (coalesce(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'SUBMIT_FREIGHT_PROPOSAL_SECURITY_CONTEXT_INVALID';
  END IF;
  v_submit := pg_get_functiondef(v_function);
  IF position('insert into public.freight_load_proposals' IN lower(v_submit)) = 0
    OR position('update public.freight_loads' IN lower(v_submit)) > 0 THEN
    RAISE EXCEPTION 'SUBMIT_PROPOSAL_MUST_NOT_ASSIGN_OR_UPDATE_SHARED_LOAD';
  END IF;

  v_function := 'public.select_freight_proposal(uuid)'::regprocedure;
  SELECT p.proconfig INTO v_config FROM pg_proc p WHERE p.oid = v_function;
  IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_function)
    OR NOT (coalesce(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'SELECT_FREIGHT_PROPOSAL_SECURITY_CONTEXT_INVALID';
  END IF;
  v_select := lower(pg_get_functiondef(v_function));
  IF position('only the buyer' IN v_select) = 0
    OR position('status = ''approved''' IN v_select) = 0
    OR position('set driver_id = v_proposal.driver_id' IN v_select) = 0
    OR position('supplier_responded_at = coalesce' IN v_select) = 0
    OR position('for update of fl' IN v_select) = 0 THEN
    RAISE EXCEPTION 'BUYER_SELECTION_MUST_BE_AUTHORIZED_AND_SERIALIZED';
  END IF;

  v_function := 'public.respond_to_freight_proposal(uuid,boolean)'::regprocedure;
  SELECT p.proconfig INTO v_config FROM pg_proc p WHERE p.oid = v_function;
  IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_function)
    OR NOT (coalesce(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'SUPPLIER_RESPONSE_SECURITY_CONTEXT_INVALID';
  END IF;
  v_respond := lower(regexp_replace(pg_get_functiondef(v_function), '[[:space:]]+', ' ', 'g'));
  IF position('supplier rejection of a buyer-selected driver is not permitted' IN v_respond) = 0
    OR position('only the supplier' IN v_respond) > 0
    OR position('set driver_id = v_proposal.driver_id' IN v_respond) > 0 THEN
    RAISE EXCEPTION 'SUPPLIER_MUST_NOT_HAVE_DRIVER_REJECTION_OR_ASSIGNMENT_AUTHORITY';
  END IF;

  v_function := 'public.reject_freight_proposal_by_buyer(uuid)'::regprocedure;
  SELECT p.proconfig INTO v_config FROM pg_proc p WHERE p.oid = v_function;
  IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_function)
    OR NOT (coalesce(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'BUYER_REJECTION_SECURITY_CONTEXT_INVALID';
  END IF;
  v_buyer_reject := lower(regexp_replace(pg_get_functiondef(v_function), '[[:space:]]+', ' ', 'g'));
  IF position('only the buyer' IN v_buyer_reject) = 0
    OR position('status is distinct from ''pending''' IN v_buyer_reject) = 0
    OR position('buyer_rejected' IN v_buyer_reject) = 0
    OR position('for update of fl' IN v_buyer_reject) = 0 THEN
    RAISE EXCEPTION 'BUYER_REJECTION_MUST_BE_AUTHORIZED_SERIALIZED_AND_AUDITED';
  END IF;

  v_function := 'private.enforce_approved_driver_freight_assignment()'::regprocedure;
  SELECT p.proconfig INTO v_config FROM pg_proc p WHERE p.oid = v_function;
  IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_function)
    OR NOT (coalesce(v_config, ARRAY[]::text[]) @> ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'FINAL_ASSIGNMENT_GUARD_SECURITY_CONTEXT_INVALID';
  END IF;
  v_guard := lower(pg_get_functiondef(v_function));
  IF position('v_is_marketplace and' IN v_guard) = 0
    OR position('old.pre_order_id is not null' IN v_guard) = 0
    OR position('new.pre_order_id is distinct from old.pre_order_id' IN v_guard) = 0
    OR position('old.driver_id is not null and new.driver_id is null' IN v_guard) = 0
    OR position('approved_proposal.status = ''approved''' IN v_guard) = 0
    OR position('approved_proposal.selected_at is not null' IN v_guard) = 0
    OR position('approved_proposal.supplier_responded_at is not null' IN v_guard) = 0
    OR position('new.buyer_quote_approved is distinct from true' IN v_guard) = 0
    OR position('new.supplier_quote_approved is distinct from true' IN v_guard) = 0
    OR position('new.driver_quote_status is distinct from ''approved''' IN v_guard) = 0
    OR position('new.created_by = new.driver_id' IN v_guard) = 0
    OR position('to_regclass(''public.freight_load_proposals'') is null' IN v_guard) = 0
    OR position('execute $proposal_check$' IN v_guard) = 0 THEN
    RAISE EXCEPTION 'FINAL_ASSIGNMENT_GUARD_MUST_REMAIN_FAIL_CLOSED_AND_REQUIRE_BOTH_COMMERCIAL_APPROVALS';
  END IF;

  SELECT count(*) INTO v_trigger_count
  FROM pg_trigger
  WHERE tgrelid = 'public.freight_loads'::regclass
    AND tgname IN (
      'trg_enforce_approved_driver_freight_assignment',
      'trg_enforce_approved_driver_freight_assignment_update'
    )
    AND NOT tgisinternal;

  IF v_trigger_count <> 2 THEN
    RAISE EXCEPTION 'APPROVED_DRIVER_ASSIGNMENT_INSERT_AND_UPDATE_GUARDS_MUST_BOTH_EXIST';
  END IF;
END;
$contract$;
