\set ON_ERROR_STOP on

INSERT INTO public.users(id,user_type,email_verified,load_capacity_kg) VALUES
 ('10000000-0000-0000-0000-000000000001','comprador',true,NULL),
 ('10000000-0000-0000-0000-000000000002','agricultor',true,NULL),
 ('10000000-0000-0000-0000-000000000003','motorista',true,1000),
 ('10000000-0000-0000-0000-000000000004','motorista',true,100),
 ('10000000-0000-0000-0000-000000000005','motorista',false,2000);

INSERT INTO public.products(id,user_id)
VALUES('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002');

INSERT INTO public.pre_orders(id,user_id,product_id,status)
VALUES(
 '30000000-0000-0000-0000-000000000001',
 '10000000-0000-0000-0000-000000000001',
 '20000000-0000-0000-0000-000000000001',
 'accepted'
);

INSERT INTO public.freight_loads(
 id,pre_order_id,status,product_id,product_name,weight_kg,origin_label,destination_label,
 created_by,supplier_id,driver_quote_status,driver_offered_price
) VALUES (
 '40000000-0000-0000-0000-000000000001',
 '30000000-0000-0000-0000-000000000001',
 'available',
 '20000000-0000-0000-0000-000000000001',
 'Milho',
 500,
 'Huambo',
 'Luanda',
 '10000000-0000-0000-0000-000000000001',
 '10000000-0000-0000-0000-000000000002',
 'not_offered',
 NULL
);

DO $test$
DECLARE
  v_load_id uuid := '40000000-0000-0000-0000-000000000001';
  v_driver_ok uuid := '10000000-0000-0000-0000-000000000003';
  v_driver_small uuid := '10000000-0000-0000-0000-000000000004';
  v_driver_unverified uuid := '10000000-0000-0000-0000-000000000005';
  v_supplier uuid := '10000000-0000-0000-0000-000000000002';
BEGIN
  IF (SELECT count(*) FROM public.notifications
      WHERE user_id=v_driver_ok AND type='freight_load'
        AND metadata->>'freight_load_id'=v_load_id::text) <> 1 THEN
    RAISE EXCEPTION 'eligible verified driver did not receive exactly one load notification';
  END IF;

  IF EXISTS (SELECT 1 FROM public.notifications WHERE user_id IN (v_driver_small,v_driver_unverified)
      AND type='freight_load' AND metadata->>'freight_load_id'=v_load_id::text) THEN
    RAISE EXCEPTION 'ineligible or unverified driver received a load notification';
  END IF;

  IF (SELECT supplier_quote_approved FROM public.freight_loads WHERE id=v_load_id) IS DISTINCT FROM true
    OR (SELECT buyer_quote_approved FROM public.freight_loads WHERE id=v_load_id) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'supplier approval must be non-blocking while buyer approval starts false';
  END IF;

  UPDATE public.freight_loads
  SET driver_quote_status='pending_buyer_approval',
      driver_offered_price=75000
  WHERE id=v_load_id;

  IF (SELECT count(*) FROM public.notifications
      WHERE user_id=v_supplier AND type='freight_quote'
        AND metadata->>'freight_load_id'=v_load_id::text
        AND metadata->>'path'='/perfil?tab=orders') <> 1 THEN
    RAISE EXCEPTION 'supplier did not receive the driver freight quote notification';
  END IF;

  IF (SELECT supplier_quote_approved FROM public.freight_loads WHERE id=v_load_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'supplier freight approval became blocking after driver quote update';
  END IF;
END;
$test$;
