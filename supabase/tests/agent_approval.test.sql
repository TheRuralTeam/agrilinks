\set ON_ERROR_STOP on
INSERT INTO auth.users(id) VALUES
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'),
 ('00000000-0000-4000-8000-000000000003');

INSERT INTO public.agent_tasks(id,status,assigned_agent,requested_by)
VALUES
 ('10000000-0000-4000-8000-000000000001','running','worker-test-1','00000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','running','worker-test-2','00000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000003','running','worker-test-3','00000000-0000-4000-8000-000000000001');

SET request.jwt.claim.role = 'service_role';
SELECT public.request_agent_approval(
 '10000000-0000-4000-8000-000000000001','worker-test-1','publish_listing',
 '{"listing_id":"20000000-0000-4000-8000-000000000001"}',3600
) AS approval_approved_id \gset
SELECT public.request_agent_approval(
 '10000000-0000-4000-8000-000000000002','worker-test-2','publish_listing','{}',3600
) AS approval_rejected_id \gset
SELECT public.request_agent_approval(
 '10000000-0000-4000-8000-000000000003','worker-test-3','publish_listing','{}',3600
) AS approval_expired_id \gset

DO $test$
BEGIN
 IF (SELECT status FROM public.agent_tasks WHERE id='10000000-0000-4000-8000-000000000001') <> 'waiting_approval' THEN
   RAISE EXCEPTION 'Request must move task into waiting_approval';
 END IF;
 IF (SELECT count(*) FROM public.agent_approvals WHERE status='pending') <> 3 THEN
   RAISE EXCEPTION 'Expected three pending approval records';
 END IF;
END;
$test$;

SET request.jwt.claim.role = 'authenticated';
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
SET test.is_admin = 'true';
DO $self_review$
BEGIN
  BEGIN
    PERFORM * FROM public.review_agent_approval(
      :'approval_approved_id'::uuid,'approved','Revisão independente aprovada'
    );
    RAISE EXCEPTION 'Self-review should have been rejected';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$self_review$;

SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
SELECT * FROM public.review_agent_approval(
 :'approval_approved_id'::uuid,'approved','A publicação cumpre os critérios'
);
SELECT * FROM public.review_agent_approval(
 :'approval_rejected_id'::uuid,'rejected','O conteúdo não representa produto permitido'
);

UPDATE public.agent_approvals SET expires_at = now() - interval '1 minute'
WHERE id = :'approval_expired_id'::uuid;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
SELECT * FROM public.review_agent_approval(
 :'approval_expired_id'::uuid,'approved','Aprovação fora do prazo'
);

DO $assertions$
BEGIN
 IF (SELECT status FROM public.agent_approvals WHERE id=:'approval_approved_id'::uuid) <> 'approved' THEN
   RAISE EXCEPTION 'Approved decision was not persisted';
 END IF;
 IF (SELECT status FROM public.agent_approvals WHERE id=:'approval_rejected_id'::uuid) <> 'rejected' THEN
   RAISE EXCEPTION 'Rejected decision was not persisted';
 END IF;
 IF (SELECT status FROM public.agent_approvals WHERE id=:'approval_expired_id'::uuid) <> 'expired' THEN
   RAISE EXCEPTION 'Expired decision was not persisted';
 END IF;
 IF EXISTS (
   SELECT 1 FROM public.agent_tasks
   WHERE id IN ('10000000-0000-4000-8000-000000000001',
                '10000000-0000-4000-8000-000000000002',
                '10000000-0000-4000-8000-000000000003')
     AND status <> 'waiting_approval'
 ) THEN
   RAISE EXCEPTION 'Approval decisions must not auto-execute or release tasks';
 END IF;
 IF (SELECT count(*) FROM public.agent_events WHERE event_type IN
   ('approval_requested','approval_approved','approval_rejected','approval_expired')) < 6 THEN
   RAISE EXCEPTION 'Approval audit events missing';
 END IF;
END;
$assertions$;
