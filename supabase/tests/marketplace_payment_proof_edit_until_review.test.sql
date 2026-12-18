begin;
do $$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.replace_authorized_recipient_payment_proof(uuid,text,text,text)'::regprocedure)
  into v_definition;
  if position('10 minutes' in lower(v_definition))>0
     or position('payment_proof_review_started_at is not null' in lower(v_definition))=0
     or position('authorized_payment_reconciliations' in lower(v_definition))=0 then
    raise exception 'BUYER_PROOF_EDIT_MUST_REMAIN_OPEN_UNTIL_REVIEW_OR_RECONCILIATION';
  end if;

  select pg_get_expr(pol.polwithcheck,pol.polrelid)
  into v_definition
  from pg_policy pol
  where pol.polrelid='storage.objects'::regclass
    and pol.polname='storage_objects_insert_authenticated_consolidated'
    and pol.polcmd='a'
    and exists (
      select 1
      from unnest(pol.polroles) as policy_role(role_oid)
      where policy_role.role_oid = 'authenticated'::regrole
    );

  if v_definition is null
     or position('marketplace-payment-proofs' in lower(v_definition))=0
     or position('payment_proof_review_started_at' in lower(v_definition))=0
     or position('payment_intents' in lower(v_definition))=0 then
    raise exception 'BUYER_PROOF_STORAGE_POLICY_MUST_ALLOW_REPLACEMENT_UNTIL_REVIEW';
  end if;
end;
$$;
rollback;
