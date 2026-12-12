\set ON_ERROR_STOP on
-- The receiver can read the attachment before deletion.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE object_count integer;
BEGIN
  SELECT count(*) INTO object_count FROM storage.objects
  WHERE bucket_id='chat-files';
  IF object_count <> 1 THEN RAISE EXCEPTION 'attachment must be readable before deletion'; END IF;
END;
$$;
RESET ROLE;

-- A non-sender participant cannot delete the message for everyone.
DO $$
BEGIN
  BEGIN
    PERFORM public.delete_chat_message_for_everyone('20000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'receiver unexpectedly deleted sender message';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

-- Original sender performs an atomic tombstone + queue operation.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SET ROLE authenticated;
SELECT public.delete_chat_message_for_everyone('20000000-0000-4000-8000-000000000001') AS queue_id \gset
DO $$
DECLARE message_row public.messages%rowtype;
BEGIN
  SELECT * INTO message_row FROM public.messages
  WHERE id='20000000-0000-4000-8000-000000000001';
  IF message_row.deleted_for_everyone_at IS NULL
    OR message_row.deleted_by <> auth.uid()
    OR message_row.files IS NOT NULL
    OR message_row.content <> 'agrilink-e2ee:deleted:v1' THEN
    RAISE EXCEPTION 'message tombstone was not committed correctly';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chat_attachment_deletion_queue
    WHERE message_id=message_row.id
      AND status='pending'
      AND cardinality(object_paths)=1
  ) THEN
    RAISE EXCEPTION 'attachment cleanup was not queued atomically';
  END IF;
END;
$$;
RESET ROLE;

-- The receiver immediately loses Storage read access while physical deletion is pending.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE object_count integer;
BEGIN
  SELECT count(*) INTO object_count FROM storage.objects WHERE bucket_id='chat-files';
  IF object_count <> 0 THEN
    RAISE EXCEPTION 'tombstoned attachment is still readable through Storage RLS';
  END IF;
END;
$$;
RESET ROLE;

-- Physical object deletion is intentionally not attempted in SQL. Only the privileged
-- Edge Function uses the Storage API; the queue claim/complete protocol is tested here.
SET ROLE service_role;
DO $$
DECLARE claimed record; completed boolean;
BEGIN
  SELECT * INTO claimed FROM public.claim_chat_attachment_deletion((SELECT id FROM public.chat_attachment_deletion_queue WHERE message_id='20000000-0000-4000-8000-000000000001'));
  IF claimed.queue_id IS NULL OR cardinality(claimed.object_paths) <> 1 THEN
    RAISE EXCEPTION 'service role could not claim queued object cleanup';
  END IF;
  completed := public.complete_chat_attachment_deletion((SELECT id FROM public.chat_attachment_deletion_queue WHERE message_id='20000000-0000-4000-8000-000000000001'));
  IF completed IS NOT TRUE THEN RAISE EXCEPTION 'cleanup completion was not recorded'; END IF;
  IF public.complete_chat_attachment_deletion((SELECT id FROM public.chat_attachment_deletion_queue WHERE message_id='20000000-0000-4000-8000-000000000001')) IS TRUE THEN
    RAISE EXCEPTION 'completed queue item must not complete twice';
  END IF;
END;
$$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SET ROLE authenticated;
DO $$
DECLARE same_queue uuid;
BEGIN
  same_queue := public.delete_chat_message_for_everyone('20000000-0000-4000-8000-000000000001');
  IF same_queue IS NULL THEN RAISE EXCEPTION 'idempotent delete did not return original queue id'; END IF;
  IF has_function_privilege('authenticated','public.claim_chat_attachment_deletion(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not claim privileged cleanup jobs';
  END IF;
END;
$$;
RESET ROLE;
