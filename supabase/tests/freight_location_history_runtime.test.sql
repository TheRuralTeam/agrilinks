BEGIN;

INSERT INTO public.freight_loads (id, created_by, driver_id, status)
VALUES (
  '20000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002',
  'in_transit'
);

SELECT set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000002',
  true
);
SET LOCAL ROLE authenticated;

DO $runtime$
DECLARE
  v_first_id uuid;
  v_retry_id uuid;
  v_history_count integer;
  v_latest_latitude double precision;
  v_latest_sampled_at timestamptz;
  v_error_state text;
  v_sample_id constant uuid := '30000000-0000-0000-0000-000000000001';
  v_newer_sampled_at constant timestamptz := now() - interval '5 minutes';
  v_older_sampled_at constant timestamptz := now() - interval '10 minutes';
BEGIN
  v_first_id := public.record_freight_load_location_sample(
    '20000000-0000-0000-0000-000000000001',
    v_sample_id,
    -8.8383,
    13.2344,
    8,
    2.5,
    90,
    v_newer_sampled_at
  );

  v_retry_id := public.record_freight_load_location_sample(
    '20000000-0000-0000-0000-000000000001',
    v_sample_id,
    -8.8383,
    13.2344,
    8,
    2.5,
    90,
    v_newer_sampled_at
  );

  IF v_first_id IS DISTINCT FROM v_retry_id THEN
    RAISE EXCEPTION 'An identical retry must return the original GPS history ID';
  END IF;

  SELECT count(*) INTO v_history_count
  FROM public.freight_load_location_history
  WHERE client_sample_id = v_sample_id;

  IF v_history_count <> 1 THEN
    RAISE EXCEPTION 'An identical retry must create exactly one GPS history row';
  END IF;

  BEGIN
    PERFORM public.record_freight_load_location_sample(
      '20000000-0000-0000-0000-000000000001',
      v_sample_id,
      -8.9000,
      13.2344,
      8,
      2.5,
      90,
      v_newer_sampled_at
    );
    RAISE EXCEPTION 'Reusing a sample ID with a different payload must fail';
  EXCEPTION
    WHEN SQLSTATE '22023' THEN
      NULL;
  END;

  PERFORM public.record_freight_load_location_sample(
    '20000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000002',
    -8.9000,
    13.2500,
    9,
    1.5,
    180,
    v_older_sampled_at
  );

  SELECT latitude, sampled_at
    INTO v_latest_latitude, v_latest_sampled_at
  FROM public.freight_load_locations
  WHERE freight_load_id = '20000000-0000-0000-0000-000000000001';

  IF v_latest_latitude IS DISTINCT FROM -8.8383
    OR v_latest_sampled_at IS DISTINCT FROM v_newer_sampled_at THEN
    RAISE EXCEPTION 'An older delayed sample must not replace the latest GPS position';
  END IF;

  RAISE NOTICE 'PASS: identical retry, duplicate payload rejection and out-of-order GPS protection';
END;
$runtime$;

RESET ROLE;
SELECT set_config(
  'request.jwt.claim.sub',
  '10000000-0000-0000-0000-000000000099',
  true
);
SET LOCAL ROLE authenticated;

DO $authorization$
DECLARE
  v_error_state text;
BEGIN
  BEGIN
    PERFORM public.record_freight_load_location_sample(
      '20000000-0000-0000-0000-000000000001',
      '30000000-0000-0000-0000-000000000003',
      -8.8383,
      13.2344,
      8,
      NULL,
      NULL,
      now() - interval '1 minute'
    );
    RAISE EXCEPTION 'A user who is not the assigned driver must be rejected';
  EXCEPTION
    WHEN SQLSTATE '42501' THEN
      NULL;
  END;

  RAISE NOTICE 'PASS: a user who is not the assigned driver cannot record GPS';
END;
$authorization$;

RESET ROLE;
ROLLBACK;
