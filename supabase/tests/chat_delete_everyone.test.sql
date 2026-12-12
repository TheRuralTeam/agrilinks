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

-- Only the original sender can claim their own cleanup queue. The receiver cannot.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE claimed_count integer;
BEGIN
  SELECT count(*) INTO claimed_count FROM public.claim_my_chat_attachment_deletions();
  IF claimed_count <> 0 THEN RAISE EXCEPTION 'receiver claimed sender-owned cleanup job'; END IF;
  IF has_function_privilege('anon','public.claim_my_chat_attachment_deletions()','EXECUTE') THEN
    RAISE EXCEPTION 'anonymous role must not claim cleanup jobs';
  END IF;
END;
$$;
RESET ROLE;

-- Sender claims the path, removes it through Storage API under the existing owner DELETE
-- policy, then marks the durable queue complete. SQL never deletes storage.objects.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SET ROLE authenticated;
DO $$
DECLARE claimed record; completed boolean; qid uuid;
BEGIN
  SELECT * INTO claimed FROM public.claim_my_chat_attachment_deletions();
  IF claimed.queue_id IS NULL OR cardinality(claimed.object_paths) <> 1 THEN
    RAISE EXCEPTION 'sender could not claim queued object cleanup';
  END IF;
  qid := claimed.queue_id;
  completed := public.complete_my_chat_attachment_deletion(qid);
  IF completed IS NOT TRUE THEN RAISE EXCEPTION 'cleanup completion was not recorded'; END IF;
  IF public.complete_my_chat_attachment_deletion(qid) IS TRUE THEN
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
  IF has_function_privilege('anon','public.complete_my_chat_attachment_deletion(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'anonymous must not complete cleanup jobs';
  END IF;
END;
$$;
RESET ROLE;
