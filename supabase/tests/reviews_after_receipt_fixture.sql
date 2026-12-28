CREATE SCHEMA IF NOT EXISTS auth;
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END;
$roles$;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.pre_orders (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  product_id uuid NOT NULL,
  status text NOT NULL,
  payment_status text NOT NULL
);
CREATE TABLE public.products (id uuid PRIMARY KEY,user_id uuid NOT NULL);
CREATE TABLE public.freight_loads (
  id uuid PRIMARY KEY,
  pre_order_id uuid NOT NULL,
  status text NOT NULL,
  driver_id uuid,
  delivered_at timestamptz,
  supplier_handover_confirmed_at timestamptz,
  driver_pickup_confirmed_at timestamptz,
  driver_delivery_confirmed_at timestamptz,
  buyer_receipt_confirmed_at timestamptz
);
CREATE TABLE public.freight_delivery_evidence (
  freight_load_id uuid NOT NULL,
  driver_id uuid NOT NULL,
  photo_path text,
  signature_path text
);
CREATE TABLE public.marketplace_purchase_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pre_order_id uuid NOT NULL,
  reviewer_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  driver_id uuid,
  supplier_rating smallint NOT NULL,
  driver_rating smallint,
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((driver_id IS NULL AND driver_rating IS NULL) OR (driver_id IS NOT NULL AND driver_rating IS NOT NULL)),
  UNIQUE(pre_order_id,reviewer_id)
);
GRANT SELECT ON public.marketplace_purchase_reviews TO authenticated;
INSERT INTO public.pre_orders VALUES
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','completed','paid'),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','completed','paid');
INSERT INTO public.products VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002');
INSERT INTO public.freight_loads VALUES
 ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','delivered','10000000-0000-4000-8000-000000000003',now(),now(),now(),now(),now()),
 ('40000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','delivered',NULL,now(),NULL,NULL,NULL,now());
INSERT INTO public.freight_delivery_evidence VALUES
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','delivery/photo.jpg','delivery/signature.png');
