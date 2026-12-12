\set ON_ERROR_STOP on
-- The receiver can read the attachment before deletion.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE object_count integer; legacy_count integer;
BEGIN
  SELECT count(*) INTO object_count FROM storage.objects
  WHERE bucket_id='chat-files';
  IF object_count <> 1 THEN RAISE EXCEPTION 'attachment must be readable before deletion'; END IF;
  SELECT count(*) INTO legacy_count FROM storage.objects WHERE bucket_id='chatfiles';
  IF legacy_count <> 1 THEN RAISE EXCEPTION 'legacy chatfiles access was not preserved'; END IF;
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
$tombstone_guard$;

-- Clients cannot bypass the RPC to tombstone a message without a queue or restore a deleted one.
DO $tombstone_guard$
BEGIN
  BEGIN
    UPDATE public.messages
    SET deleted_for_everyone_at=clock_timestamp(),
        deleted_by=auth.uid(),
        content='agrilink-e2ee:deleted:v1',
        files=null
    WHERE id='20000000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'direct tombstone update unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    UPDATE public.messages
    SET files='[{"path":"00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000001","encrypted":true,"sender_id":"00000000-0000-4000-8000-000000000001"}]'::jsonb
    WHERE id='20000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'deleted message resurrection unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$tombstone_guard$;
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

-- Either participant can complete cleanup after the sender's atomic tombstone.
-- This prevents an offline sender from leaving inaccessible objects indefinitely.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE claimed record; completed boolean;
BEGIN
  SELECT * INTO claimed FROM public.claim_chat_attachment_deletions_for_participant();
  IF claimed.queue_id IS NULL OR cardinality(claimed.object_paths) <> 1 THEN
    RAISE EXCEPTION 'conversation participant could not claim queued object cleanup';
  END IF;
  completed := public.complete_chat_attachment_deletion_for_participant(claimed.queue_id);
  IF completed IS NOT TRUE THEN RAISE EXCEPTION 'participant cleanup completion was not recorded'; END IF;
  IF public.complete_chat_attachment_deletion_for_participant(claimed.queue_id) IS TRUE THEN
    RAISE EXCEPTION 'completed queue item must not complete twice';
  END IF;
  IF has_function_privilege('anon','public.claim_chat_attachment_deletions_for_participant()','EXECUTE') THEN
    RAISE EXCEPTION 'anonymous role must not claim cleanup jobs';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='storage' AND tablename='objects'
      AND policyname='Participants can delete tombstoned chat attachments'
  ) THEN
    RAISE EXCEPTION 'participant Storage DELETE policy is missing';
  END IF;
END;
$$;
RESET ROLE;

-- Isolated PostgreSQL fixture only: exercise the participant DELETE RLS predicate.
-- Production clients must use supabase.storage.from(...).remove(...), never SQL DELETE.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SET ROLE authenticated;
DO $storage_delete_policy$
DECLARE deleted_count integer;
BEGIN
  DELETE FROM storage.objects
  WHERE bucket_id='chat-files'
    AND name='00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  IF deleted_count <> 1 THEN
    RAISE EXCEPTION 'participant DELETE policy did not authorize tombstoned attachment cleanup';
  END IF;
END;
$storage_delete_policy$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SET ROLE authenticated;
DO $$
DECLARE same_queue uuid;
BEGIN
  same_queue := public.delete_chat_message_for_everyone('20000000-0000-4000-8000-000000000001');
  IF same_queue IS NULL THEN RAISE EXCEPTION 'idempotent delete did not return original queue id'; END IF;
  IF has_function_privilege('anon','public.complete_chat_attachment_deletion_for_participant(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'anonymous must not complete cleanup jobs';
  END IF;
END;
$$;
RESET ROLE;
