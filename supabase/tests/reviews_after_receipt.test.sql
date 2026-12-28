DO $test$
DECLARE v_id uuid; v_count integer; v_rating smallint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
  SET LOCAL ROLE authenticated;
  v_id := public.submit_marketplace_purchase_review(
    '30000000-0000-4000-8000-000000000001',5::smallint,4::smallint,'Entrega concluída'
  );
  IF v_id IS NULL THEN RAISE EXCEPTION 'review RPC returned no id'; END IF;
  SELECT count(*),max(driver_rating) INTO v_count,v_rating
  FROM public.marketplace_purchase_reviews
  WHERE pre_order_id='30000000-0000-4000-8000-000000000001';
  IF v_count<>1 OR v_rating<>4 THEN RAISE EXCEPTION 'completed purchase review not persisted'; END IF;
  PERFORM public.submit_marketplace_purchase_review(
    '30000000-0000-4000-8000-000000000001',4::smallint,5::smallint,'Actualizada'
  );
  SELECT count(*),max(driver_rating) INTO v_count,v_rating
  FROM public.marketplace_purchase_reviews
  WHERE pre_order_id='30000000-0000-4000-8000-000000000001';
  IF v_count<>1 OR v_rating<>5 THEN RAISE EXCEPTION 'review upsert is not idempotent'; END IF;
  v_id := public.submit_marketplace_purchase_review(
    '30000000-0000-4000-8000-000000000002',5::smallint,NULL::smallint,'Recolha confirmada sem motorista'
  );
  IF v_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.marketplace_purchase_reviews
    WHERE pre_order_id='30000000-0000-4000-8000-000000000002'
      AND driver_id IS NULL AND driver_rating IS NULL
  ) THEN
    RAISE EXCEPTION 'supplier-only review after confirmed receipt was not persisted';
  END IF;
END;
$test$;
