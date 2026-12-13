-- Verify custody review actor separation is enforced by the table itself.
do $test$
declare
  v_id uuid;
begin
  insert into public.payment_authorized_recipients(custody_verified_at,custody_created_by,custody_verified_by)
  values(null,null,null);

  begin
    insert into public.payment_authorized_recipients(custody_verified_at,custody_created_by,custody_verified_by)
    values(now(),null,'40000000-0000-0000-0000-000000000001');
    raise exception 'TEST_EXPECTED_CUSTODY_CREATOR_REQUIRED';
  exception when check_violation then
    if sqlerrm not like '%payment_authorized_recipients_custody_review_separation_check%' then raise; end if;
  end;

  begin
    insert into public.payment_authorized_recipients(custody_verified_at,custody_created_by,custody_verified_by)
    values(now(),'40000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001');
    raise exception 'TEST_EXPECTED_DISTINCT_CUSTODY_ACTORS';
  exception when check_violation then
    if sqlerrm not like '%payment_authorized_recipients_custody_review_separation_check%' then raise; end if;
  end;

  begin
    insert into public.payment_authorized_recipients(custody_verified_at,custody_created_by,custody_verified_by)
    values(null,null,'40000000-0000-0000-0000-000000000002');
    raise exception 'TEST_EXPECTED_VERIFIER_WITHOUT_VERIFICATION_REJECTION';
  exception when check_violation then
    if sqlerrm not like '%payment_authorized_recipients_custody_review_separation_check%' then raise; end if;
  end;

  insert into public.payment_authorized_recipients(custody_verified_at,custody_created_by,custody_verified_by)
  values(now(),'40000000-0000-0000-0000-000000000003','40000000-0000-0000-0000-000000000004')
  returning id into v_id;

  begin
    update public.payment_authorized_recipients
    set custody_verified_by=null
    where id=v_id;
    raise exception 'TEST_EXPECTED_VERIFIER_CLEAR_REJECTION';
  exception when check_violation then
    if sqlerrm not like '%payment_authorized_recipients_custody_review_separation_check%' then raise; end if;
  end;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.payment_authorized_recipients'::regclass
      and conname='payment_authorized_recipients_custody_review_separation_check'
      and convalidated
  ) then
    raise exception 'CUSTODY_REVIEW_SEPARATION_CONSTRAINT_NOT_VALIDATED';
  end if;
end;
$test$;
