-- Driver licence evidence, controlled review and immutable audit history.
-- Documents remain private in the existing driver-vehicle-documents bucket.

ALTER TABLE public.driver_licenses
  ADD COLUMN IF NOT EXISTS front_document_path text,
  ADD COLUMN IF NOT EXISTS back_document_path text,
  ADD COLUMN IF NOT EXISTS review_notes text,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz DEFAULT now();

CREATE OR REPLACE FUNCTION private.can_manage_driver_compliance()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND (
      public.has_admin_permission(auth.uid(), 'manage_users'::public.admin_permission)
      OR public.is_root_admin(auth.uid())
      OR public.is_agrilink_admin()
    );
$function$;

REVOKE ALL ON FUNCTION private.can_manage_driver_compliance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_manage_driver_compliance() TO authenticated;

CREATE TABLE IF NOT EXISTS public.driver_license_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  previous_status text,
  new_status text NOT NULL CHECK (new_status IN ('pending_review','approved','rejected')),
  notes text,
  front_document_path text,
  back_document_path text,
  license_number_snapshot text NOT NULL,
  license_categories_snapshot text[] NOT NULL,
  expires_at_snapshot date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS driver_license_reviews_driver_created_idx
  ON public.driver_license_reviews (driver_id, created_at DESC);

ALTER TABLE public.driver_license_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Drivers and admins read licence review history" ON public.driver_license_reviews;
CREATE POLICY "Drivers and admins read licence review history"
  ON public.driver_license_reviews
  FOR SELECT TO authenticated
  USING (
    driver_id = (SELECT auth.uid())
    OR private.can_manage_driver_compliance()
  );

REVOKE ALL ON public.driver_license_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.driver_license_reviews TO authenticated;

DROP POLICY IF EXISTS "Drivers can update own licence" ON public.driver_licenses;
CREATE POLICY "Drivers can update own licence"
  ON public.driver_licenses
  FOR UPDATE TO authenticated
  USING (driver_id = (SELECT auth.uid()))
  WITH CHECK (driver_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Admins can manage driver licences" ON public.driver_licenses;
CREATE POLICY "Admins can manage driver licences"
  ON public.driver_licenses
  FOR ALL TO authenticated
  USING (private.can_manage_driver_compliance())
  WITH CHECK (private.can_manage_driver_compliance());

CREATE OR REPLACE FUNCTION public.protect_driver_license_review_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT private.can_manage_driver_compliance() THEN
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
      OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
      OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
      OR NEW.review_notes IS DISTINCT FROM OLD.review_notes THEN
      RAISE EXCEPTION 'Only an authorized administrator can change driver licence review state'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.license_number IS DISTINCT FROM OLD.license_number
      OR NEW.license_categories IS DISTINCT FROM OLD.license_categories
      OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
      OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
      OR NEW.issuing_authority IS DISTINCT FROM OLD.issuing_authority
      OR NEW.front_document_path IS DISTINCT FROM OLD.front_document_path
      OR NEW.back_document_path IS DISTINCT FROM OLD.back_document_path THEN
      NEW.verification_status := 'pending_review';
      NEW.reviewed_at := NULL;
      NEW.reviewed_by := NULL;
      NEW.review_notes := NULL;
      NEW.submitted_at := now();
    END IF;
  END IF;

  IF NEW.front_document_path IS NOT NULL
    AND NEW.front_document_path !~ (
      '^' || NEW.driver_id::text || '/license/front-[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|webp)$'
    ) THEN
    RAISE EXCEPTION 'Invalid driving licence front document path' USING ERRCODE = '22023';
  END IF;

  IF NEW.back_document_path IS NOT NULL
    AND NEW.back_document_path !~ (
      '^' || NEW.driver_id::text || '/license/back-[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|webp)$'
    ) THEN
    RAISE EXCEPTION 'Invalid driving licence back document path' USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;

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
    IF v_license.front_document_path IS NULL OR v_license.back_document_path IS NULL THEN
      RAISE EXCEPTION 'Both sides of the driving licence must be submitted before approval' USING ERRCODE = '23514';
    END IF;
    IF v_license.issued_at > current_date OR v_license.expires_at < current_date
      OR v_license.expires_at <= v_license.issued_at THEN
      RAISE EXCEPTION 'Driving licence issue and expiry dates are invalid or expired' USING ERRCODE = '23514';
    END IF;
    IF cardinality(v_license.license_categories) = 0
      OR length(btrim(v_license.license_number)) < 3
      OR length(btrim(v_license.issuing_authority)) < 2 THEN
      RAISE EXCEPTION 'Driving licence details are incomplete' USING ERRCODE = '23514';
    END IF;
  END IF;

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

  RETURN v_review_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_review_driver_license(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_driver_license(uuid, text, text) TO authenticated;

-- Private evidence: only the owner and authorized compliance administrators can read.
DROP POLICY IF EXISTS "Driving licence owners and admins read evidence" ON storage.objects;
CREATE POLICY "Driving licence owners and admins read evidence"
  ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'driver-vehicle-documents'
    AND (private.can_manage_driver_compliance()
      OR (storage.foldername(name))[1] = (SELECT auth.uid())::text)
    AND (storage.foldername(name))[2] = 'license'
  );

DROP POLICY IF EXISTS "Drivers upload own licence evidence" ON storage.objects;
CREATE POLICY "Drivers upload own licence evidence"
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'driver-vehicle-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (storage.foldername(name))[2] = 'license'
    AND name ~* '^[0-9a-f-]{36}/license/(front|back)-[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|webp)$'
    AND lower(coalesce(metadata->>'mimetype','')) IN ('application/pdf','image/jpeg','image/png','image/webp')
    AND EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = (SELECT auth.uid())
        AND u.user_type::text = 'motorista'
    )
  );

DROP POLICY IF EXISTS "Drivers delete unreferenced licence evidence" ON storage.objects;
CREATE POLICY "Drivers delete unreferenced licence evidence"
  ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'driver-vehicle-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (storage.foldername(name))[2] = 'license'
    AND NOT EXISTS (
      SELECT 1 FROM public.driver_licenses dl
      WHERE dl.driver_id = (SELECT auth.uid())
        AND name IN (dl.front_document_path, dl.back_document_path)
    )
  );

COMMENT ON COLUMN public.driver_licenses.front_document_path IS 'Private Storage path for the front side of the driving licence.';
COMMENT ON COLUMN public.driver_licenses.back_document_path IS 'Private Storage path for the reverse side of the driving licence.';
COMMENT ON TABLE public.driver_license_reviews IS 'Append-only administrative audit trail for driving licence verification.';
