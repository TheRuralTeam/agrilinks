CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS auth;
DO $roles$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END;
$roles$;
CREATE TABLE public.users(id uuid PRIMARY KEY,user_type text,email_verified boolean,load_capacity_kg numeric);
CREATE TABLE public.pre_orders(id uuid PRIMARY KEY,status text,payment_status text);
CREATE TABLE public.driver_licenses(driver_id uuid,verification_status text,issued_at date,expires_at date);
CREATE TABLE public.driver_vehicles(
 id uuid PRIMARY KEY,driver_id uuid,is_active boolean,verification_status text,capacity_kg numeric,
 brakes_ok boolean,tires_ok boolean,lights_ok boolean,body_condition text,
 maintenance_valid_until date,inspection_valid_until date,insurance_valid_until date
);
CREATE TABLE public.notifications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,type text,title text,message text,metadata jsonb
);
CREATE TABLE public.freight_loads(
 id uuid PRIMARY KEY,pre_order_id uuid,status text,created_by uuid,product_name text,weight_kg numeric,
 origin_label text,destination_label text
);
INSERT INTO public.users VALUES
 ('10000000-0000-4000-8000-000000000001','motorista',true,10000),
 ('10000000-0000-4000-8000-000000000002','motorista',true,10000),
 ('10000000-0000-4000-8000-000000000003','motorista',true,10000),
 ('10000000-0000-4000-8000-000000000004','motorista',false,10000),
 ('10000000-0000-4000-8000-000000000005','comprador',true,null);
INSERT INTO public.pre_orders VALUES
 ('20000000-0000-4000-8000-000000000001','accepted','unpaid');
INSERT INTO public.driver_licenses VALUES
 ('10000000-0000-4000-8000-000000000001','approved',current_date-1,current_date+365),
 ('10000000-0000-4000-8000-000000000002','pending_review',current_date-1,current_date+365),
 ('10000000-0000-4000-8000-000000000003','approved',current_date-1,current_date+365),
 ('10000000-0000-4000-8000-000000000004','approved',current_date-1,current_date+365);
INSERT INTO public.driver_vehicles VALUES
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',true,'approved',5000,true,true,true,'good',current_date+30,current_date+30,current_date+30),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',true,'approved',5000,true,true,true,'good',current_date+30,current_date+30,current_date+30),
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003',true,'approved',500,true,true,true,'good',current_date+30,current_date+30,current_date+30),
 ('30000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004',true,'approved',5000,true,true,true,'good',current_date+30,current_date+30,current_date+30);
