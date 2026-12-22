\set ON_ERROR_STOP on
DO $schedule$
DECLARE
  v_helper text;
  v_submit text;
  v_supplier text;
  v_accept text;
  v_select text;
  v_update text;
  v_reminders text;
  v_proposal_read text;
  v_trigger text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='freight_loads' AND column_name='pickup_window_start'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='freight_loads' AND column_name='expected_arrival_at'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='freight_load_proposals' AND column_name='pickup_window_end'
  ) THEN
    RAISE EXCEPTION 'FREIGHT_SCHEDULE_WINDOW_COLUMNS_MISSING';
  END IF;

  IF to_regprocedure('private.assert_driver_freight_schedule_available(uuid,uuid,timestamptz,timestamptz,integer,integer,integer)') IS NULL
    OR to_regprocedure('public.get_driver_freight_schedule(timestamptz,timestamptz)') IS NULL
    OR to_regprocedure('public.update_driver_freight_schedule(uuid,timestamptz,timestamptz)') IS NULL
    OR to_regprocedure('public.process_freight_schedule_reminders()') IS NULL
    OR to_regprocedure('public.get_my_freight_proposals_with_schedule()') IS NULL THEN
    RAISE EXCEPTION 'FREIGHT_SCHEDULE_RPC_MISSING';
  END IF;

  IF to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,boolean)') IS NOT NULL
    OR to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)') IS NULL THEN
    RAISE EXCEPTION 'LEGACY_FREIGHT_QUOTE_RPC_MUST_BE_REMOVED_AND_SCHEDULED_RPC_PRESENT';
  END IF;

  IF has_function_privilege('anon','public.get_driver_freight_schedule(timestamptz,timestamptz)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.get_driver_freight_schedule(timestamptz,timestamptz)','EXECUTE')
    OR has_function_privilege('anon','public.update_driver_freight_schedule(uuid,timestamptz,timestamptz)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.update_driver_freight_schedule(uuid,timestamptz,timestamptz)','EXECUTE')
    OR has_function_privilege('authenticated','public.process_freight_schedule_reminders()','EXECUTE')
    OR has_function_privilege('anon','public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)','EXECUTE')
    OR has_function_privilege('anon','public.get_my_freight_proposals_with_schedule()','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.get_my_freight_proposals_with_schedule()','EXECUTE')
    OR has_function_privilege('authenticated','private.assert_driver_freight_schedule_available(uuid,uuid,timestamptz,timestamptz,integer,integer,integer)','EXECUTE')
    OR has_function_privilege('authenticated','private.set_freight_schedule_defaults()','EXECUTE') THEN
    RAISE EXCEPTION 'FREIGHT_SCHEDULE_RPC_ACL_INVALID';
  END IF;

  v_helper := lower(pg_get_functiondef('private.assert_driver_freight_schedule_available(uuid,uuid,timestamptz,timestamptz,integer,integer,integer)'::regprocedure));
  IF position('pg_advisory_xact_lock' IN v_helper)=0
    OR position('greatest(' IN v_helper)=0
    OR position('p_pickup_end' IN v_helper)=0
    OR position('schedule_buffer_before_minutes' IN v_helper)=0
    OR position('schedule_buffer_after_minutes' IN v_helper)=0
    OR position('interval ''4 hours''' IN v_helper)=0
    OR position('least(' IN v_helper)=0
    OR position('public.freight_load_proposals' IN v_helper)=0
    OR position('status=''selected''' IN v_helper)=0
    OR position('reposition_to_candidate' IN v_helper)=0
    OR position('reposition_from_candidate' IN v_helper)=0
    OR position('radians(' IN v_helper)=0 THEN
    RAISE EXCEPTION 'DRIVER_CAPACITY_GUARD_MUST_SERIALIZE_AND_COMPARE_FULL_TIME_WINDOWS';
  END IF;

  v_submit := lower(pg_get_functiondef('public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean)'::regprocedure));
  IF position('p_pickup_window_start' IN v_submit)=0
    OR position('p_pickup_window_end' IN v_submit)=0
    OR position('assert_driver_freight_schedule_available' IN v_submit)=0 THEN
    RAISE EXCEPTION 'DRIVER_QUOTE_MUST_VALIDATE_PICKUP_WINDOW_AND_CAPACITY';
  END IF;

  -- Supplier response is now informational only: buyer selection is the
  -- single assignment decision after the driver's proposal and schedule check.
  v_supplier := lower(pg_get_functiondef('public.respond_to_freight_proposal(uuid,boolean)'::regprocedure));
  IF position('only the linked supplier' IN v_supplier)=0
    OR position('supplier_cannot_veto_buyer_selected_driver' IN v_supplier)=0
    OR position('assert_driver_freight_schedule_available' IN v_supplier)>0
    OR position('set driver_id = v_proposal.driver_id' IN v_supplier)>0 THEN
    RAISE EXCEPTION 'SUPPLIER_RESPONSE_MUST_NOT_REASSIGN_OR_VETO_BUYER_SELECTION';
  END IF;

  v_accept := lower(pg_get_functiondef('public.accept_freight_load(uuid,uuid,boolean)'::regprocedure));
  IF position('assert_driver_freight_schedule_available' IN v_accept)=0 THEN
    RAISE EXCEPTION 'NON_MARKETPLACE_FREIGHT_ACCEPTANCE_MUST_CHECK_DRIVER_CAPACITY';
  END IF;

  v_select := lower(pg_get_functiondef('public.select_freight_proposal(uuid)'::regprocedure));
  IF position('assert_driver_freight_schedule_available' IN v_select)=0 THEN
    RAISE EXCEPTION 'BUYER_SELECTION_MUST_RESERVE_THE_SELECTED_DRIVER_WINDOW';
  END IF;

  v_update := lower(pg_get_functiondef('public.update_driver_freight_schedule(uuid,timestamptz,timestamptz)'::regprocedure));
  IF position('insert into private.freight_schedule_change_events' IN v_update)=0 THEN
    RAISE EXCEPTION 'DRIVER_RESCHEDULING_MUST_WRITE_AN_IMMUTABLE_AUDIT_EVENT';
  END IF;

  v_reminders := lower(pg_get_functiondef('public.process_freight_schedule_reminders()'::regprocedure));
  IF position('24h' IN v_reminders)=0 OR position('2h' IN v_reminders)=0 OR position('30m' IN v_reminders)=0
    OR position('on conflict do nothing' IN v_reminders)=0 THEN
    RAISE EXCEPTION 'SCHEDULE_REMINDERS_MUST_BE_IDEMPOTENT_AT_ALL_THREE_LEAD_TIMES';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM cron.job
    WHERE jobname='agrilink-freight-schedule-reminders'
      AND schedule='*/5 * * * *'
      AND active
  ) THEN
    RAISE EXCEPTION 'FREIGHT_SCHEDULE_REMINDER_CRON_JOB_MISSING';
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='private.freight_schedule_reminder_events'::regclass)
    OR has_table_privilege('authenticated','private.freight_schedule_reminder_events','SELECT')
    OR has_table_privilege('anon','private.freight_schedule_reminder_events','SELECT') THEN
    RAISE EXCEPTION 'FREIGHT_REMINDER_EVENT_LEDGER_MUST_REMAIN_PRIVATE';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='private.freight_schedule_change_events'::regclass)
    OR has_table_privilege('authenticated','private.freight_schedule_change_events','SELECT')
    OR has_table_privilege('anon','private.freight_schedule_change_events','SELECT') THEN
    RAISE EXCEPTION 'FREIGHT_SCHEDULE_CHANGE_AUDIT_MUST_REMAIN_PRIVATE';
  END IF;
END;
$schedule$;
