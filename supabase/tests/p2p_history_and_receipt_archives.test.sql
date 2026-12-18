-- Contract tests for complete P2P history and private financial receipt archives.
-- Run after migration on a disposable database; this file does not create transactions or move money.
do $$
declare
  v_definition text;
  v_bucket_public boolean;
begin
  select pg_get_functiondef('public.get_my_p2p_operations()'::regprocedure) into v_definition;
  if position('limit 100' in lower(v_definition)) > 0 then
    raise exception 'P2P_HISTORY_STILL_HAS_HARD_LIMIT';
  end if;

  select pg_get_functiondef('public.get_my_p2p_operations_page(integer,timestamp with time zone,uuid)'::regprocedure)
    into v_definition;
  if position('p_before_created_at' in v_definition)=0
     or position('p_before_id' in v_definition)=0
     or position('p2p_history_cursor_invalid' in lower(v_definition))=0
     or position('p2p_actor_can_view_order' in v_definition)=0 then
    raise exception 'P2P_KEYSET_PAGINATION_CONTRACT_INVALID';
  end if;

  select pg_get_functiondef('public.get_p2p_transaction_receipt_v2(uuid)'::regprocedure)
    into v_definition;
  if position('beneficiary_account' in v_definition)=0
     or position('p2p_fund_traces' in lower(v_definition))=0
     or position('destination_account_identifier_snapshot' in lower(v_definition))=0
     or position('p2p_actor_can_view_order' in v_definition)=0 then
    raise exception 'P2P_RECEIPT_ACCOUNT_OR_ACCESS_CONTRACT_INVALID';
  end if;

  select pg_get_functiondef('public.get_payment_reconciliation_receipt(uuid)'::regprocedure)
    into v_definition;
  if position('FINANCIAL_RECEIPT_FORBIDDEN' in v_definition)=0
     or position('bank_credit_reference' in v_definition)=0 then
    raise exception 'PAYMENT_RECONCILIATION_RECEIPT_CONTRACT_INVALID';
  end if;

  select pg_get_functiondef('public.get_my_payment_reconciliation_receipts()'::regprocedure)
    into v_definition;
  if position('can_access_financial_receipt' in v_definition)=0
     or position('auth.uid()' in v_definition)=0 then
    raise exception 'RECONCILIATION_HISTORY_ACCESS_CONTRACT_INVALID';
  end if;

  select pg_get_functiondef('public.get_marketplace_payout_receipt(uuid)'::regprocedure)
    into v_definition;
  if position('FINANCIAL_RECEIPT_FORBIDDEN' in v_definition)=0
     or position('MARKETPLACE_PAYOUT_NOT_PAID' in v_definition)=0
     or position('payout_reference' in v_definition)=0
     or position('masked_account_label' in v_definition)=0 then
    raise exception 'PAYOUT_RECEIPT_CONTRACT_INVALID';
  end if;

  select b.public into v_bucket_public from storage.buckets b where b.id='financial-receipts';
  if v_bucket_public is distinct from false then
    raise exception 'FINANCIAL_RECEIPTS_BUCKET_MUST_BE_PRIVATE';
  end if;

  if position('p_user_id is distinct from auth.uid()' in lower(pg_get_functiondef('public.can_access_financial_receipt(text,uuid,uuid)'::regprocedure)))=0 then
    raise exception 'RECEIPT_ACCESS_HELPER_MUST_BIND_UID_TO_AUTH_UID';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='financial_receipt_archives'
      and policyname='Users read related financial receipt archives'
  ) then raise exception 'RECEIPT_ARCHIVE_RLS_POLICY_MISSING'; end if;

  -- Storage object policies are consolidated by command/role. Assert the
  -- effective private receipt predicate rather than the retired policy name.
  if not exists (
    select 1 from pg_policies
    where schemaname='storage' and tablename='objects'
      and policyname='storage_objects_select_authenticated_consolidated'
      and cmd='SELECT'
      and 'authenticated'=any(roles)
      and position('financial-receipts' in coalesce(qual,'')) > 0
      and position('financial_receipt_archives' in coalesce(qual,'')) > 0
      and position('can_access_financial_receipt' in coalesce(qual,'')) > 0
      and position('a.storage_path = objects.name' in coalesce(qual,'')) > 0
  ) then raise exception 'RECEIPT_STORAGE_READ_POLICY_MISSING'; end if;

  if has_function_privilege('anon','public.get_my_p2p_operations_page(integer,timestamp with time zone,uuid)','EXECUTE') then
    raise exception 'ANON_MUST_NOT_EXECUTE_P2P_HISTORY_PAGE';
  end if;
  if has_function_privilege('anon','public.get_p2p_transaction_receipt_v2(uuid)','EXECUTE') then
    raise exception 'ANON_MUST_NOT_EXECUTE_P2P_RECEIPT';
  end if;
  if has_function_privilege('anon','public.get_payment_reconciliation_receipt(uuid)','EXECUTE') then
    raise exception 'ANON_MUST_NOT_EXECUTE_PAYMENT_RECEIPT';
  end if;
  if has_function_privilege('anon','public.get_my_payment_reconciliation_receipts()','EXECUTE') then
    raise exception 'ANON_MUST_NOT_EXECUTE_RECONCILIATION_HISTORY';
  end if;
  if has_function_privilege('anon','public.get_marketplace_payout_receipt(uuid)','EXECUTE') then
    raise exception 'ANON_MUST_NOT_EXECUTE_PAYOUT_RECEIPT';
  end if;
end $$;

select 'p2p_history_and_receipt_archive_contracts_passed' as result;
