DO $test$
DECLARE
  v_gate_constraint boolean;
  v_enable_guard boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.p2p_manual_bank_configuration'::regclass
      AND conname = 'p2p_manual_bank_live_gate_closed_check'
      AND pg_get_constraintdef(oid) ILIKE '%enabled IS FALSE%'
  ) INTO v_gate_constraint;

  IF NOT v_gate_constraint THEN
    RAISE EXCEPTION 'Manual P2P gate must remain disabled until a custody provider is integrated';
  END IF;

  SELECT position(
    'P2P_LIVE_GATE_LOCKED_CUSTODY_PROVIDER_REQUIRED'
    IN pg_get_functiondef(
      'public.admin_configure_p2p_manual_bank(boolean,text)'::regprocedure
    )
  ) > 0 INTO v_enable_guard;

  IF NOT v_enable_guard THEN
    RAISE EXCEPTION 'Admin RPC must reject attempts to enable the manual P2P live gate';
  END IF;
END;
$test$;
