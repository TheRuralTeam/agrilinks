\set ON_ERROR_STOP on

DO $acl$
BEGIN
  IF has_function_privilege('anon', 'public.list_pending_agent_approvals(integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.review_agent_approval(uuid,text,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.request_agent_approval(uuid,text,text,jsonb,integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.list_pending_agent_approvals(integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.review_agent_approval(uuid,text,text,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.request_agent_approval(uuid,text,text,jsonb,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Approval RPC grants are not correctly restricted';
  END IF;
END;
$acl$;
INSERT INTO auth.users(id) VALUES
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'),
 ('00000000-0000-4000-8000-000000000003');

INSERT INTO public.agent_tasks(id,task_type,status,assigned_agent,requested_by)
VALUES
 ('10000000-0000-4000-8000-000000000001','admin_review','running','worker-test-1','00000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','admin_review','running','worker-test-2','00000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000003','admin_review','running','worker-test-3','00000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000004','admin_review','running','worker-test-4','00000000-0000-4000-8000-000000000001');

SET request.jwt.claim.role = 'service_role';
SELECT public.request_agent_approval(
 '10000000-0000-4000-8000-000000000001','worker-test-1','publish_listing',
 '{"listing_id":"20000000-0000-4000-8000-000000000001"}',3600
);
SELECT public.request_agent_approval(
 '10000000-0000-4000-8000-000000000002','worker-test-2','publish_listing','{}',3600
);
SELECT public.request_agent_approval(
 '10000000-0000-4000-8000-000000000003','worker-test-3','publish_listing','{}',3600
);
SELECT public.request_agent_approval(
 '10000000-0000-4000-8000-000000000004','worker-test-4','publish_listing','{}',3600
);

DO $test$
BEGIN
 IF (SELECT status FROM public.agent_tasks WHERE id='10000000-0000-4000-8000-000000000001') <> 'waiting_approval' THEN
   RAISE EXCEPTION 'Request must move task into waiting_approval';
 END IF;
 IF (SELECT count(*) FROM public.agent_approvals WHERE status='pending') <> 4 THEN
   RAISE EXCEPTION 'Expected four pending approval records';
 END IF;
END;
$test$;

SET request.jwt.claim.role = 'authenticated';
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
SET test.is_admin = 'true';
DO $queue$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.list_pending_agent_approvals(10);
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'Admin queue should list four pending approvals, got %', v_count;
  END IF;
END;
$queue$;

DO $self_review$
DECLARE v_approval_id uuid;
BEGIN
  SELECT id INTO v_approval_id FROM public.agent_approvals
  WHERE task_id='10000000-0000-4000-8000-000000000001';
  BEGIN
    PERFORM * FROM public.review_agent_approval(
      v_approval_id,'approved','Revisão independente aprovada'
    );
    RAISE EXCEPTION 'Self-review should have been rejected';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$self_review$;

SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
SELECT * FROM public.review_agent_approval(
 (SELECT id FROM public.agent_approvals WHERE task_id='10000000-0000-4000-8000-000000000001'),
 'approved','A publicação cumpre os critérios'
);
SELECT * FROM public.review_agent_approval(
 (SELECT id FROM public.agent_approvals WHERE task_id='10000000-0000-4000-8000-000000000002'),
 'rejected','O conteúdo não representa produto permitido'
);

UPDATE public.agent_approvals SET expires_at = now() - interval '1 minute'
WHERE task_id='10000000-0000-4000-8000-000000000004';
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
SELECT * FROM public.list_pending_agent_approvals(10);

UPDATE public.agent_approvals SET expires_at = now() - interval '1 minute'
WHERE task_id='10000000-0000-4000-8000-000000000003';
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
SELECT * FROM public.review_agent_approval(
 (SELECT id FROM public.agent_approvals WHERE task_id='10000000-0000-4000-8000-000000000003'),
 'approved','Aprovação fora do prazo'
);

DO $assertions$
BEGIN
 IF (SELECT status FROM public.agent_approvals WHERE task_id='10000000-0000-4000-8000-000000000001') <> 'approved' THEN
   RAISE EXCEPTION 'Approved decision was not persisted';
 END IF;
 IF (SELECT status FROM public.agent_approvals WHERE task_id='10000000-0000-4000-8000-000000000002') <> 'rejected' THEN
   RAISE EXCEPTION 'Rejected decision was not persisted';
 END IF;
 IF (SELECT status FROM public.agent_approvals WHERE task_id='10000000-0000-4000-8000-000000000003') <> 'expired' THEN
   RAISE EXCEPTION 'Expired decision was not persisted';
 END IF;
 IF (SELECT status FROM public.agent_approvals WHERE task_id='10000000-0000-4000-8000-000000000004') <> 'expired' THEN
   RAISE EXCEPTION 'Listing the approval queue must expire overdue decisions';
 END IF;
 IF (SELECT error_code FROM public.agent_tasks WHERE id='10000000-0000-4000-8000-000000000004') <> 'AGENT_APPROVAL_EXPIRED' THEN
   RAISE EXCEPTION 'Queue expiration must close the corresponding task';
 END IF;
 IF (SELECT status FROM public.agent_tasks WHERE id='10000000-0000-4000-8000-000000000001') <> 'waiting_approval' THEN
   RAISE EXCEPTION 'Approved proposal must remain blocked until an executor exists';
 END IF;
 IF (SELECT status FROM public.agent_tasks WHERE id='10000000-0000-4000-8000-000000000002') <> 'failed'
    OR (SELECT error_code FROM public.agent_tasks WHERE id='10000000-0000-4000-8000-000000000002') <> 'AGENT_PROPOSAL_REJECTED' THEN
   RAISE EXCEPTION 'Rejected proposal must close the task with an audit reason';
 END IF;
 IF (SELECT status FROM public.agent_tasks WHERE id='10000000-0000-4000-8000-000000000003') <> 'failed'
    OR (SELECT error_code FROM public.agent_tasks WHERE id='10000000-0000-4000-8000-000000000003') <> 'AGENT_APPROVAL_EXPIRED' THEN
   RAISE EXCEPTION 'Expired proposal must close the task';
 END IF;
 IF (SELECT count(*) FROM public.agent_events WHERE event_type IN
   ('approval_requested','approval_approved','approval_rejected','approval_expired')) < 8 THEN
   RAISE EXCEPTION 'Approval audit events missing';
 END IF;
END;
$assertions$;
