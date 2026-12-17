-- Scope the driving-licence review guard bypass to the audited RPC update only.
begin;
CREATE OR REPLACE FUNCTION public.admin_review_driver_license(
  p_driver_id uuid,
  p_status text,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_license public.driver_licenses%ROWTYPE;
  v_review_id uuid;
  v_actor uuid := auth.uid();
  v_previous_rpc_setting text := coalesce(current_setting('app.driver_license_review_rpc', true), '');
BEGIN
  IF v_actor IS NULL OR NOT private.can_manage_driver_compliance() THEN
    RAISE EXCEPTION 'Driver compliance review permission required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('pending_review', 'approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid driving licence review status' USING ERRCODE = '22023';
  END IF;
  IF p_status = 'rejected' AND length(btrim(coalesce(p_notes, ''))) < 5 THEN
    RAISE EXCEPTION 'A meaningful rejection reason is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_license
  FROM public.driver_licenses
  WHERE driver_id = p_driver_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Driving licence record not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_status = 'approved' THEN
    IF v_license.front_document_path IS NULL OR v_license.back_document_path IS NULL
      OR v_license.issued_at > current_date OR v_license.expires_at < current_date
      OR v_license.expires_at <= v_license.issued_at
      OR cardinality(v_license.license_categories) = 0
      OR length(btrim(v_license.license_number)) < 3
      OR length(btrim(v_license.issuing_authority)) < 2 THEN
      RAISE EXCEPTION 'Licence documents and details must be complete and valid before approval'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  PERFORM set_config('app.driver_license_review_rpc', 'on', true);
  UPDATE public.driver_licenses
  SET verification_status = p_status,
      reviewed_at = now(),
      reviewed_by = v_actor,
      review_notes = nullif(btrim(coalesce(p_notes, '')), '')
  WHERE driver_id = p_driver_id;

  INSERT INTO public.driver_license_reviews (
    driver_id, actor_id, previous_status, new_status, notes,
    front_document_path, back_document_path, license_number_snapshot,
    license_categories_snapshot, expires_at_snapshot
  ) VALUES (
    p_driver_id, v_actor, v_license.verification_status, p_status,
    nullif(btrim(coalesce(p_notes, '')), ''),
    v_license.front_document_path, v_license.back_document_path,
    v_license.license_number, v_license.license_categories, v_license.expires_at
  )
  RETURNING id INTO v_review_id;

  PERFORM set_config('app.driver_license_review_rpc', v_previous_rpc_setting, true);
  RETURN v_review_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_review_driver_license(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_driver_license(uuid, text, text) TO authenticated;
commit;