-- The purchase lifecycle marks the preorder completed when the buyer confirms
-- receipt. Reviews must remain available after that terminal transition.
CREATE OR REPLACE FUNCTION public.submit_marketplace_purchase_review(
  p_pre_order_id uuid,
  p_supplier_rating smallint,
  p_driver_rating smallint DEFAULT NULL,
  p_comment text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_order public.pre_orders%ROWTYPE;
  v_supplier uuid;
  v_driver uuid;
  v_freight_id uuid;
  v_review_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_pre_order_id IS NULL
    OR p_supplier_rating NOT BETWEEN 0 AND 5
    OR (p_driver_rating IS NOT NULL AND p_driver_rating NOT BETWEEN 0 AND 5)
    OR (p_comment IS NOT NULL AND char_length(p_comment) > 1200) THEN
    RAISE EXCEPTION 'INVALID_REVIEW_INPUT' USING ERRCODE = '22023';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders po
  WHERE po.id = p_pre_order_id
  FOR UPDATE;

  IF NOT FOUND OR v_order.user_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'PURCHASE_REVIEW_NOT_ALLOWED' USING ERRCODE = '42501';
  END IF;

  -- Keep the payment gate, but accept the completed/delivered states produced
  -- by the buyer-confirmed receipt workflow.
  IF v_order.status NOT IN ('accepted', 'completed', 'delivered')
    OR v_order.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'PAID_ACCEPTED_PURCHASE_REQUIRED' USING ERRCODE = '23514';
  END IF;

  SELECT p.user_id INTO v_supplier
  FROM public.products p
  WHERE p.id = v_order.product_id;

  IF v_supplier IS NULL THEN
    RAISE EXCEPTION 'PURCHASE_SUPPLIER_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  SELECT fl.id, fl.driver_id INTO v_freight_id, v_driver
  FROM public.freight_loads fl
  WHERE fl.pre_order_id = v_order.id
    AND fl.status = 'delivered'
    AND fl.buyer_receipt_confirmed_at IS NOT NULL
  ORDER BY fl.delivered_at DESC NULLS LAST
  LIMIT 1;

  IF v_freight_id IS NULL THEN
    RAISE EXCEPTION 'BUYER_CONFIRMED_DELIVERY_REQUIRED' USING ERRCODE = '23514';
  END IF;

  IF v_driver IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.freight_loads fl
      WHERE fl.id = v_freight_id
        AND fl.supplier_handover_confirmed_at IS NOT NULL
        AND fl.driver_pickup_confirmed_at IS NOT NULL
        AND fl.driver_delivery_confirmed_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'DELIVERY_MILESTONES_REQUIRED_FOR_REVIEW' USING ERRCODE = '23514';
    END IF;

    IF p_driver_rating IS NULL THEN
      RAISE EXCEPTION 'DRIVER_RATING_REQUIRED' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.freight_delivery_evidence de
      WHERE de.freight_load_id = v_freight_id
        AND de.driver_id = v_driver
        AND de.photo_path IS NOT NULL
        AND de.signature_path IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'DELIVERY_EVIDENCE_REQUIRED_FOR_REVIEW' USING ERRCODE = '23514';
    END IF;
  ELSIF p_driver_rating IS NOT NULL THEN
    RAISE EXCEPTION 'DRIVER_NOT_ASSIGNED_TO_PURCHASE' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.marketplace_purchase_reviews (
    pre_order_id,
    reviewer_id,
    supplier_id,
    driver_id,
    supplier_rating,
    driver_rating,
    comment
  )
  VALUES (
    v_order.id,
    v_actor,
    v_supplier,
    v_driver,
    p_supplier_rating,
    p_driver_rating,
    NULLIF(BTRIM(p_comment), '')
  )
  ON CONFLICT (pre_order_id, reviewer_id) DO UPDATE
  SET supplier_id = EXCLUDED.supplier_id,
      driver_id = EXCLUDED.driver_id,
      supplier_rating = EXCLUDED.supplier_rating,
      driver_rating = EXCLUDED.driver_rating,
      comment = EXCLUDED.comment,
      updated_at = now()
  RETURNING id INTO v_review_id;

  RETURN v_review_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_marketplace_purchase_review(uuid, smallint, smallint, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_marketplace_purchase_review(uuid, smallint, smallint, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
