-- Complete the human decision record for proposals emitted by agents.
-- Approval records decisions only; it never executes the proposed side effect.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_approvals_one_pending_action
  ON public.agent_approvals(task_id, action_type)
  WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.request_agent_approval(
  p_task_id uuid,
  p_worker_id text,
  p_action_type text,
  p_request_payload jsonb DEFAULT '{}'::jsonb,
  p_expires_in_seconds integer DEFAULT 86400
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_task public.agent_tasks;
  v_approval_id uuid;
BEGIN
  IF (auth.jwt() ->> 'role') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL
     OR p_worker_id IS NULL OR length(btrim(p_worker_id)) < 3 OR length(p_worker_id) > 120
     OR p_action_type IS NULL OR length(btrim(p_action_type)) NOT BETWEEN 1 AND 120
     OR p_request_payload IS NULL OR jsonb_typeof(p_request_payload) <> 'object'
     OR p_expires_in_seconds IS NULL OR p_expires_in_seconds NOT BETWEEN 60 AND 604800 THEN
    RAISE EXCEPTION 'invalid_approval_request' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_task
  FROM public.agent_tasks
  WHERE id = p_task_id AND status = 'running' AND assigned_agent = p_worker_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task_lease_lost' USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.agent_approvals(
    task_id, action_type, requested_by, request_payload, expires_at
  ) VALUES (
    p_task_id, p_action_type, v_task.requested_by, p_request_payload,
    now() + make_interval(secs => p_expires_in_seconds)
  )
  ON CONFLICT (task_id, action_type) WHERE status = 'pending'
  DO NOTHING
  RETURNING id INTO v_approval_id;

  IF v_approval_id IS NULL THEN
    SELECT id INTO v_approval_id
    FROM public.agent_approvals
    WHERE task_id = p_task_id AND action_type = p_action_type AND status = 'pending'
    ORDER BY created_at DESC LIMIT 1;
  END IF;

  UPDATE public.agent_tasks
  SET status = 'waiting_approval', locked_at = NULL, updated_at = now()
  WHERE id = p_task_id;

  INSERT INTO public.agent_events(task_id, event_type, actor_type, payload)
  VALUES (p_task_id, 'approval_requested', 'agent',
    jsonb_build_object('approval_id', v_approval_id, 'action_type', p_action_type));

  RETURN v_approval_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_agent_approval(
  p_approval_id uuid,
  p_decision text,
  p_reason text,
  p_decision_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE(approval_id uuid, approval_status text, task_id uuid, task_status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_approval public.agent_approvals;
  v_task public.agent_tasks;
  v_reviewer uuid := auth.uid();
  v_next_status text;
BEGIN
  IF v_reviewer IS NULL OR NOT (
    public.is_root_admin(v_reviewer)
    OR public.has_admin_permission(v_reviewer, 'manage_users'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'admin_permission_required' USING ERRCODE = '42501';
  END IF;
  IF p_approval_id IS NULL
     OR p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected')
     OR p_reason IS NULL OR length(btrim(p_reason)) < 8 OR length(p_reason) > 1000
     OR p_decision_payload IS NULL OR jsonb_typeof(p_decision_payload) <> 'object' THEN
    RAISE EXCEPTION 'invalid_approval_decision' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_approval
  FROM public.agent_approvals
  WHERE id = p_approval_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'approval_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_approval.status <> 'pending' THEN
    RAISE EXCEPTION 'approval_already_decided' USING ERRCODE = '55000';
  END IF;
  IF v_approval.expires_at IS NOT NULL AND v_approval.expires_at <= now() THEN
    UPDATE public.agent_approvals SET status = 'expired', updated_at = now()
    WHERE id = p_approval_id;
    UPDATE public.agent_tasks SET status = 'failed', error_code = 'AGENT_APPROVAL_EXPIRED',
      updated_at = now() WHERE id = v_approval.task_id;
    INSERT INTO public.agent_events(task_id, event_type, actor_type, payload)
    VALUES (v_approval.task_id, 'approval_expired', 'system',
      jsonb_build_object('approval_id', p_approval_id));
    RETURN QUERY SELECT p_approval_id, 'expired'::text, v_approval.task_id, 'failed'::text;
    RETURN;
  END IF;
  IF v_approval.requested_by = v_reviewer THEN
    RAISE EXCEPTION 'independent_reviewer_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_task FROM public.agent_tasks WHERE id = v_approval.task_id FOR UPDATE;
  IF NOT FOUND OR v_task.status <> 'waiting_approval' THEN
    RAISE EXCEPTION 'task_not_waiting_for_approval' USING ERRCODE = '55000';
  END IF;

  v_next_status := p_decision;
  UPDATE public.agent_approvals
  SET status = v_next_status, reviewed_by = v_reviewer,
      reason = btrim(p_reason), decision_payload = p_decision_payload,
      decided_at = now(), updated_at = now()
  WHERE id = p_approval_id;

  IF p_decision = 'rejected' THEN
    UPDATE public.agent_tasks SET status = 'failed',
      error_code = 'AGENT_PROPOSAL_REJECTED', updated_at = now()
    WHERE id = v_task.id;
    v_task.status := 'failed';
  END IF;

  -- A decision is an auditable human verdict, not permission to execute code.
  -- The task remains waiting_approval until a separately reviewed consumer
  -- implements and validates the approved action.
  INSERT INTO public.agent_events(task_id, event_type, actor_type, actor_id, payload)
  VALUES (v_task.id, CASE WHEN p_decision = 'approved' THEN 'approval_approved' ELSE 'approval_rejected' END,
    'human', v_reviewer,
    jsonb_build_object('approval_id', p_approval_id, 'reason', btrim(p_reason)));

  RETURN QUERY SELECT p_approval_id, v_next_status, v_task.id, v_task.status;
END;
$$;


CREATE OR REPLACE FUNCTION public.list_pending_agent_approvals(p_limit integer DEFAULT 50)
RETURNS TABLE(
  approval_id uuid,
  task_id uuid,
  task_type text,
  action_type text,
  requested_by uuid,
  request_payload jsonb,
  expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_reviewer uuid := auth.uid();
  v_expired record;
BEGIN
  IF v_reviewer IS NULL OR NOT (
    public.is_root_admin(v_reviewer)
    OR public.has_admin_permission(v_reviewer, 'manage_users'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'admin_permission_required' USING ERRCODE = '42501';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invalid_limit' USING ERRCODE = '22023';
  END IF;

  FOR v_expired IN
    SELECT a.id, a.task_id
    FROM public.agent_approvals a
    WHERE a.status = 'pending' AND a.expires_at IS NOT NULL AND a.expires_at <= now()
    ORDER BY a.expires_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 100
  LOOP
    UPDATE public.agent_approvals SET status = 'expired', updated_at = now()
    WHERE id = v_expired.id;
    UPDATE public.agent_tasks SET status = 'failed',
      error_code = 'AGENT_APPROVAL_EXPIRED', updated_at = now()
    WHERE id = v_expired.task_id AND status = 'waiting_approval';
    INSERT INTO public.agent_events(task_id, event_type, actor_type, payload)
    VALUES (v_expired.task_id, 'approval_expired', 'system',
      jsonb_build_object('approval_id', v_expired.id));
  END LOOP;

  RETURN QUERY
  SELECT a.id, a.task_id, t.task_type, a.action_type, a.requested_by,
         jsonb_strip_nulls(jsonb_build_object(
           'summary', left(coalesce(a.request_payload ->> 'summary', a.request_payload ->> 'reason'), 500),
           'listing_id', a.request_payload ->> 'listing_id',
           'product_id', a.request_payload ->> 'product_id',
           'category', a.request_payload ->> 'category',
           'proposed_status', a.request_payload ->> 'proposed_status',
           'confidence', a.request_payload ->> 'confidence'
         )), a.expires_at, a.created_at
  FROM public.agent_approvals a
  JOIN public.agent_tasks t ON t.id = a.task_id
  WHERE a.status = 'pending' AND t.status = 'waiting_approval'
  ORDER BY a.created_at ASC
  LIMIT p_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_pending_agent_approvals(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_pending_agent_approvals(integer) TO authenticated;

REVOKE ALL ON FUNCTION public.request_agent_approval(uuid,text,text,jsonb,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_agent_approval(uuid,text,text,jsonb,integer) TO service_role;

REVOKE ALL ON FUNCTION public.review_agent_approval(uuid,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_agent_approval(uuid,text,text,jsonb) TO authenticated;

COMMIT;
