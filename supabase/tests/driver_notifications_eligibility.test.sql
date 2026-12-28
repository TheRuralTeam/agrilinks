CREATE TRIGGER trg_notify_verified_drivers_of_preorder_load
AFTER INSERT ON public.freight_loads
FOR EACH ROW EXECUTE FUNCTION public.notify_verified_drivers_of_preorder_load();

INSERT INTO public.freight_loads
(id,pre_order_id,status,created_by,product_name,weight_kg,origin_label,destination_label)
VALUES
('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','available','10000000-0000-4000-8000-000000000005','Milho',1000,'Huambo','Luanda');

DO $test$
DECLARE v_count integer; v_driver uuid;
BEGIN
 SELECT count(*) INTO v_count FROM public.notifications WHERE type='freight_load';
 IF v_count<>1 THEN RAISE EXCEPTION 'expected one eligible driver notification, got %',v_count; END IF;
 SELECT user_id INTO v_driver FROM public.notifications WHERE type='freight_load';
 IF v_driver<>'10000000-0000-4000-8000-000000000001' THEN
   RAISE EXCEPTION 'notification sent to ineligible driver %',v_driver;
 END IF;
 IF has_function_privilege('anon','public.notify_verified_drivers_of_preorder_load()','EXECUTE')
   OR has_function_privilege('authenticated','public.notify_verified_drivers_of_preorder_load()','EXECUTE')
   OR NOT has_function_privilege('service_role','public.notify_verified_drivers_of_preorder_load()','EXECUTE') THEN
   RAISE EXCEPTION 'notification trigger function ACLs are not restricted';
 END IF;
END;
$test$;
