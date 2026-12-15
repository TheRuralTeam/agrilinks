-- Enforce custody reviewer separation as a database invariant.
-- The read-only production audit found no rows violating this rule.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.payment_authorized_recipients'::regclass
      and conname = 'payment_authorized_recipients_custody_review_separation_check'
  ) then
    alter table public.payment_authorized_recipients
      add constraint payment_authorized_recipients_custody_review_separation_check
      check (
        (custody_verified_at is null and custody_verified_by is null)
        or (
          custody_verified_at is not null
          and custody_created_by is not null
          and custody_verified_by is not null
          and custody_verified_by is distinct from custody_created_by
        )
      ) not valid;
  end if;
end;
$$;

alter table public.payment_authorized_recipients
  validate constraint payment_authorized_recipients_custody_review_separation_check;

comment on constraint payment_authorized_recipients_custody_review_separation_check
on public.payment_authorized_recipients is
  'A verified custody record must have distinct, non-null creator and reviewer identities; unverified records cannot retain a reviewer.';
