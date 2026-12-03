ALTER TABLE public.driver_vehicles
 ADD COLUMN IF NOT EXISTS registration_document_path text,
 ADD COLUMN IF NOT EXISTS insurance_document_path text,
 ADD COLUMN IF NOT EXISTS inspection_document_path text,
 ADD COLUMN IF NOT EXISTS photo_paths text[] NOT NULL DEFAULT '{}',
 ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
 ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id),
 ADD COLUMN IF NOT EXISTS review_notes text;
CREATE TABLE IF NOT EXISTS public.driver_vehicle_reviews(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id uuid NOT NULL REFERENCES public.driver_vehicles(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL REFERENCES auth.users(id), previous_status text,
 new_status text NOT NULL CHECK(new_status IN ('pending_review','approved','rejected')), notes text, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.driver_vehicle_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read vehicle review history" ON public.driver_vehicle_reviews;
CREATE POLICY "Admins read vehicle review history" ON public.driver_vehicle_reviews FOR SELECT TO authenticated USING(public.is_agrilink_admin());
REVOKE ALL ON public.driver_vehicle_reviews FROM anon,authenticated;
GRANT SELECT ON public.driver_vehicle_reviews TO authenticated;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('driver-vehicle-documents','driver-vehicle-documents',false,10485760,ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=10485760,allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp','application/pdf'];
DROP POLICY IF EXISTS "Drivers upload own vehicle evidence" ON storage.objects;
CREATE POLICY "Drivers upload own vehicle evidence" ON storage.objects FOR INSERT TO authenticated
WITH CHECK(bucket_id='driver-vehicle-documents' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text AND EXISTS(SELECT 1 FROM public.users u WHERE u.id=(SELECT auth.uid()) AND u.user_type::text='motorista'));
DROP POLICY IF EXISTS "Drivers and admins read vehicle evidence" ON storage.objects;
CREATE POLICY "Drivers and admins read vehicle evidence" ON storage.objects FOR SELECT TO authenticated
USING(bucket_id='driver-vehicle-documents' AND ((storage.foldername(name))[1]=(SELECT auth.uid())::text OR public.is_agrilink_admin()));
DROP POLICY IF EXISTS "Drivers update own vehicle evidence" ON storage.objects;
CREATE POLICY "Drivers update own vehicle evidence" ON storage.objects FOR UPDATE TO authenticated
USING(bucket_id='driver-vehicle-documents' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text)
WITH CHECK(bucket_id='driver-vehicle-documents' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
DROP POLICY IF EXISTS "Drivers delete own vehicle evidence" ON storage.objects;
CREATE POLICY "Drivers delete own vehicle evidence" ON storage.objects FOR DELETE TO authenticated
USING(bucket_id='driver-vehicle-documents' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
CREATE OR REPLACE FUNCTION public.review_driver_vehicle(p_vehicle_id uuid,p_status text,p_notes text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_actor uuid:=auth.uid(); v_previous text;
BEGIN
 IF v_actor IS NULL OR NOT public.is_agrilink_admin() THEN RAISE EXCEPTION 'Only an authorized administrator can review vehicles' USING ERRCODE='42501'; END IF;
 IF p_status NOT IN ('pending_review','approved','rejected') THEN RAISE EXCEPTION 'Invalid vehicle review status' USING ERRCODE='22023'; END IF;
 SELECT verification_status INTO v_previous FROM public.driver_vehicles WHERE id=p_vehicle_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle not found' USING ERRCODE='P0002'; END IF;
 UPDATE public.driver_vehicles SET verification_status=p_status,reviewed_at=CASE WHEN p_status='pending_review' THEN NULL ELSE now() END,
 reviewed_by=CASE WHEN p_status='pending_review' THEN NULL ELSE v_actor END,review_notes=NULLIF(btrim(coalesce(p_notes,'')),''),updated_at=now() WHERE id=p_vehicle_id;
 INSERT INTO public.driver_vehicle_reviews(vehicle_id,actor_id,previous_status,new_status,notes) VALUES(p_vehicle_id,v_actor,v_previous,p_status,NULLIF(btrim(coalesce(p_notes,'')),''));
 RETURN p_vehicle_id;
END $$;
REVOKE ALL ON FUNCTION public.review_driver_vehicle(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_driver_vehicle(uuid,text,text) TO authenticated;
-- Server-side approval gate: pending or rejected vehicles cannot be used for either freight path.
DO $vehicle_approval_gate$
DECLARE v_definition text;
BEGIN
 v_definition:=pg_get_functiondef('public.accept_freight_load(uuid,uuid,boolean)'::regprocedure);
 IF position('dv.verification_status <> ''rejected''' IN v_definition)=0 THEN
   RAISE EXCEPTION 'Could not safely locate vehicle verification condition in accept_freight_load';
 END IF;
 v_definition:=replace(v_definition,'dv.verification_status <> ''rejected''','dv.verification_status = ''approved''');
 EXECUTE v_definition;

 v_definition:=pg_get_functiondef('public.submit_freight_quote(uuid,text,numeric,numeric,integer,uuid,double precision,double precision,double precision,double precision,boolean)'::regprocedure);
 IF position('dv.verification_status <> ''rejected''' IN v_definition)=0 THEN
   RAISE EXCEPTION 'Could not safely locate vehicle verification condition in submit_freight_quote';
 END IF;
 v_definition:=replace(v_definition,'dv.verification_status <> ''rejected''','dv.verification_status = ''approved''');
 EXECUTE v_definition;
END
$vehicle_approval_gate$;
