do $$ begin
 if not exists(select 1 from pg_proc where proname='submit_authorized_recipient_payment_proof_with_file') then raise exception 'MISSING_FILE_SUBMISSION_RPC';end if;
 if not exists(select 1 from pg_proc where proname='replace_authorized_recipient_payment_proof') then raise exception 'MISSING_EDIT_RPC';end if;
 if not exists(select 1 from pg_proc where proname='admin_start_marketplace_payment_proof_review') then raise exception 'MISSING_REVIEW_LOCK_RPC';end if;
 if has_function_privilege('authenticated','public.submit_authorized_recipient_payment_proof(uuid,text,text)','EXECUTE') then raise exception 'LEGACY_PROOF_RPC_STILL_CALLABLE';end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='payment_intents' and column_name='payment_proof_review_started_at') then raise exception 'MISSING_REVIEW_LOCK_TIMESTAMP';end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='payment_intents' and column_name='payment_proof_submitted_at') then raise exception 'MISSING_SUBMISSION_TIMESTAMP';end if;
 if not exists(select 1 from storage.buckets where id='marketplace-payment-proofs' and public=false and file_size_limit=3145728) then raise exception 'INVALID_PROOF_BUCKET';end if;
 if position('v_intent.status <> ''pending''' in pg_get_functiondef('public.submit_authorized_recipient_payment_proof_with_file(uuid,text,text,text)'::regprocedure))=0
   or position('v_intent.payment_proof_submitted_at is not null' in pg_get_functiondef('public.submit_authorized_recipient_payment_proof_with_file(uuid,text,text,text)'::regprocedure))=0 then
   raise exception 'INITIAL_PROOF_RPC_CAN_BE_REPLAYED';
 end if;
end $$;