-- Restore the stable four-column RPC contract expected by the mobile/web clients.
-- Earlier competing-proposal migrations return (id, freight_load_id, driver_id, status).
-- PostgreSQL cannot replace a TABLE-returning function with a different OUT row type.
DROP FUNCTION public.respond_to_freight_proposal(uuid, boolean);

CREATE FUNCTION public.respond_to_freight_proposal(p_proposal_id uuid, p_approved boolean)
RETURNS TABLE(id uuid, freight_load_id uuid, driver_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_approved IS NULL THEN
    RAISE EXCEPTION 'A proposal decision is required' USING ERRCODE = '22023';
  END IF;

  SELECT fp.* INTO v_proposal
  FROM public.freight_load_proposals fp
  WHERE fp.id = p_proposal_id
  FOR UPDATE;

  IF NOT FOUND OR v_proposal.supplier_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Only the supplier linked to this proposal can inspect its assignment' USING ERRCODE = '42501';
  END IF;

  IF p_approved IS FALSE THEN
    RAISE EXCEPTION 'SUPPLIER_CANNOT_VETO_BUYER_SELECTED_DRIVER' USING ERRCODE = '42501';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads fl
  WHERE fl.id = v_proposal.freight_load_id;

  IF NOT FOUND
     OR v_proposal.status NOT IN ('approved', 'legacy_assigned')
     OR v_load.driver_id IS DISTINCT FROM v_proposal.driver_id
     OR v_load.buyer_quote_approved IS DISTINCT FROM TRUE
     OR v_load.driver_quote_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'The buyer has not confirmed this freight assignment' USING ERRCODE = '40001';
  END IF;

  RETURN QUERY
  SELECT v_proposal.id, v_proposal.freight_load_id, v_proposal.driver_id, v_proposal.status;
END;
$function$;

REVOKE ALL ON FUNCTION public.respond_to_freight_proposal(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_freight_proposal(uuid, boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
