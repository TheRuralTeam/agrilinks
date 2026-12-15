begin;

alter table public.payment_authorized_recipients
  add column if not exists custody_review_status text not null default 'not_configured',
  add column if not exists custody_review_reference text,
  add column if not exists custody_review_note text,
  add column if not exists custody_reviewed_by uuid references auth.users(id),
  add column if not exists custody_reviewed_at timestamptz;

alter table public.payment_authorized_recipients
  drop constraint if exists payment_authorized_recipients_custody_review_status_check;
alter table public.payment_authorized_recipients
  add constraint payment_authorized_recipients_custody_review_status_check
  check (custody_review_status in ('not_configured','pending_review','approved','rejected','needs_information','suspended'));

update public.payment_authorized_recipients
set custody_review_status = case
      when custody_verified_at is not null
        and custody_created_by is not null
        and custody_verified_by is not null
        and custody_created_by is distinct from custody_verified_by then 'approved'
      when custody_model <> 'unverified'
        and nullif(btrim(custody_owner_legal_name),'') is not null
        and nullif(btrim(custody_authorization_reference),'') is not null then 'pending_review'
      else 'not_configured'
    end,
    custody_review_reference = case
      when custody_verified_at is not null and custody_verified_by is not null
        then custody_authorization_reference
      else custody_review_reference
    end,
    custody_reviewed_by = case
      when custody_verified_at is not null and custody_verified_by is not null
        then custody_verified_by
      else custody_reviewed_by
    end,
    custody_reviewed_at = case
      when custody_verified_at is not null and custody_verified_by is not null
        then custody_verified_at
      else custody_reviewed_at
    end
where custody_review_status='not_configured';

alter table public.payment_authorized_recipients
  drop constraint if exists payment_authorized_recipients_custody_review_approval_check;
alter table public.payment_authorized_recipients
  add constraint payment_authorized_recipients_custody_review_approval_check
  check (
    (custody_review_status='approved' and custody_verified_at is not null and custody_verified_by is not null)
    or (custody_review_status<>'approved' and custody_verified_at is null and custody_verified_by is null)
  ) not valid;
alter table public.payment_authorized_recipients
  validate constraint payment_authorized_recipients_custody_review_approval_check;

create table if not exists private.payment_recipient_custody_events (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.payment_authorized_recipients(id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete restrict,
  event_type text not null check (event_type in ('configured','approved','rejected','needs_information','suspended','reopened')),
  previous_status text,
  new_status text not null,
  evidence_reference text,
  decision_note text,
  evidence_storage_path text,
  created_at timestamptz not null default now()
);
alter table private.payment_recipient_custody_events
  add column if not exists evidence_storage_path text;
create index if not exists payment_recipient_custody_events_recipient_idx
  on private.payment_recipient_custody_events(recipient_id, created_at desc);
alter table private.payment_recipient_custody_events enable row level security;
revoke all on private.payment_recipient_custody_events from public, anon, authenticated, service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('payment-custody-evidence','payment-custody-evidence',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do update
set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists payment_custody_evidence_admin_select on storage.objects;
create policy payment_custody_evidence_admin_select on storage.objects
for select to authenticated
using (
  bucket_id='payment-custody-evidence'
  and public.has_admin_permission(auth.uid(),'manage_payments'::public.admin_permission)
);

drop policy if exists payment_custody_evidence_admin_insert on storage.objects;
create policy payment_custody_evidence_admin_insert on storage.objects
for insert to authenticated
with check (
  bucket_id='payment-custody-evidence'
  and public.has_admin_permission(auth.uid(),'manage_payments'::public.admin_permission)
  and length(split_part(name,'/',1))=36
  and split_part(name,'/',1) ~* '^[0-9a-f-]+'
);

create or replace function private.prevent_payment_recipient_custody_event_mutation()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
begin
  raise exception 'PAYMENT_RECIPIENT_CUSTODY_HISTORY_IS_APPEND_ONLY' using errcode='42501';
end;
$function$;
revoke all on function private.prevent_payment_recipient_custody_event_mutation() from public,anon,authenticated,service_role;

drop trigger if exists trg_prevent_payment_recipient_custody_event_mutation on private.payment_recipient_custody_events;
create trigger trg_prevent_payment_recipient_custody_event_mutation
before update or delete on private.payment_recipient_custody_events
for each row execute function private.prevent_payment_recipient_custody_event_mutation();

drop trigger if exists trg_prevent_payment_recipient_custody_event_truncate on private.payment_recipient_custody_events;
create trigger trg_prevent_payment_recipient_custody_event_truncate
before truncate on private.payment_recipient_custody_events
for each statement execute function private.prevent_payment_recipient_custody_event_mutation();

create or replace function public.admin_configure_payment_recipient_custody(
  p_recipient_id uuid,
  p_custody_model text,
  p_owner_legal_name text,
  p_partner_name text,
  p_authorization_reference text
)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_previous_status text;
  v_account_holder text;
begin
  perform public.assert_payment_admin();
  if p_custody_model is null or p_custody_model not in ('agrilink_account','licensed_partner','authorized_representative')
    or nullif(btrim(p_owner_legal_name),'') is null
    or nullif(btrim(p_authorization_reference),'') is null
    or (p_custody_model in ('licensed_partner','authorized_representative') and nullif(btrim(p_partner_name),'') is null) then
    raise exception 'INSTITUTIONAL_CUSTODY_DETAILS_REQUIRED' using errcode='22023';
  end if;

  select custody_review_status,account_holder into v_previous_status,v_account_holder
  from public.payment_authorized_recipients
  where id=p_recipient_id
  for update;
  if not found then
    raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002';
  end if;
  if lower(regexp_replace(btrim(v_account_holder),'\s+',' ','g')) is distinct from lower(regexp_replace(btrim(p_owner_legal_name),'\s+',' ','g')) then
    raise exception 'CUSTODY_OWNER_MUST_MATCH_BANK_ACCOUNT_HOLDER' using errcode='23514';
  end if;

  update public.payment_authorized_recipients
  set custody_model=p_custody_model,
      custody_owner_legal_name=btrim(p_owner_legal_name),
      custody_partner_name=case when p_custody_model='licensed_partner' then btrim(p_partner_name) else null end,
      custody_principal_legal_name=case when p_custody_model='authorized_representative' then btrim(p_partner_name) else null end,
      custody_authorization_reference=btrim(p_authorization_reference),
      custody_created_by=auth.uid(),
      custody_verified_by=null,
      custody_verified_at=null,
      custody_review_status='pending_review',
      custody_review_reference=null,
      custody_review_note=null,
      custody_reviewed_by=null,
      custody_reviewed_at=null,
      active=false,
      activated_by=null,
      updated_by=auth.uid(),
      updated_at=now()
  where id=p_recipient_id;

  insert into private.payment_recipient_custody_events(
    recipient_id,actor_user_id,event_type,previous_status,new_status,evidence_reference,decision_note
  )
  values(
    p_recipient_id,auth.uid(),'configured',v_previous_status,'pending_review',
    btrim(p_authorization_reference),'Enquadramento submetido para revisão independente.'
  );
end;
$function$;

drop function if exists public.admin_review_payment_recipient_custody(uuid,text,text,text);
drop function if exists public.admin_verify_payment_recipient_custody(uuid);

create or replace function public.admin_set_payment_recipient_active(
  p_recipient_id uuid,
  p_active boolean
)
returns boolean
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_rec public.payment_authorized_recipients%rowtype;
begin
  perform public.assert_payment_admin();
  select * into v_rec
  from public.payment_authorized_recipients
  where id=p_recipient_id and archived_at is null
  for update;
  if not found then
    raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002';
  end if;

  if p_active then
    if v_rec.verified_at is null or v_rec.verified_by is null then
      raise exception 'RECIPIENT_MUST_BE_VERIFIED' using errcode='22023';
    end if;
    if v_rec.custody_review_status <> 'approved'
      or v_rec.custody_verified_at is null
      or v_rec.custody_verified_by is null
      or v_rec.custody_reviewed_by is distinct from v_rec.custody_verified_by then
      raise exception 'RECIPIENT_CUSTODY_MUST_BE_APPROVED' using errcode='22023';
    end if;
    if v_rec.created_by is null
      or v_rec.created_by=auth.uid()
      or v_rec.verified_by=auth.uid()
      or v_rec.created_by=v_rec.verified_by then
      raise exception 'SEPARATION_OF_DUTIES_REQUIRED' using errcode='42501';
    end if;
  end if;

  update public.payment_authorized_recipients
  set active=p_active,
      activated_by=case when p_active then auth.uid() else null end,
      updated_by=auth.uid(),
      updated_at=now()
  where id=p_recipient_id;

  insert into public.audit_logs(user_id,action,event_type,details)
  values(
    auth.uid(),
    case when p_active then 'payment_recipient.activated' else 'payment_recipient.deactivated' end,
    case when p_active then 'PAYMENT_RECIPIENT_ACTIVATED' else 'PAYMENT_RECIPIENT_DEACTIVATED' end,
    jsonb_build_object('recipient_id',p_recipient_id,'activated_by',case when p_active then auth.uid() else null end)
  );
  return true;
end;
$function$;

revoke all on function public.admin_set_payment_recipient_active(uuid,boolean) from public,anon;
grant execute on function public.admin_set_payment_recipient_active(uuid,boolean) to authenticated;
create or replace function public.admin_review_payment_recipient_custody(
  p_recipient_id uuid,
  p_decision text,
  p_evidence_reference text,
  p_decision_note text,
  p_evidence_storage_path text default null
)
returns table(review_status text, reviewed_at timestamptz)
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_recipient public.payment_authorized_recipients%rowtype;
  v_next_status text;
begin
  perform public.assert_payment_admin();

  if p_decision is null or p_decision not in ('approve','reject','needs_information','suspend')
    or nullif(btrim(p_evidence_reference),'') is null
    or nullif(btrim(p_decision_note),'') is null
    or (p_decision='approve' and nullif(btrim(p_evidence_storage_path),'') is null) then
    raise exception 'CUSTODY_REVIEW_DECISION_EVIDENCE_AND_REASON_REQUIRED' using errcode='22023';
  end if;

  select *
  into v_recipient
  from public.payment_authorized_recipients
  where id=p_recipient_id and archived_at is null
  for update;
  if not found then
    raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002';
  end if;

  if v_recipient.custody_model not in ('agrilink_account','licensed_partner','authorized_representative')
    or v_recipient.custody_created_by is null
    or v_recipient.custody_created_by=auth.uid()
    or nullif(btrim(v_recipient.custody_owner_legal_name),'') is null
    or nullif(btrim(v_recipient.custody_authorization_reference),'') is null
    or (v_recipient.custody_model='licensed_partner' and nullif(btrim(v_recipient.custody_partner_name),'') is null)
    or lower(regexp_replace(btrim(v_recipient.custody_owner_legal_name),'\s+',' ','g')) is distinct from lower(regexp_replace(btrim(v_recipient.account_holder),'\s+',' ','g'))
    or (v_recipient.custody_model='authorized_representative'
      and nullif(btrim(v_recipient.custody_principal_legal_name),'') is null) then
    raise exception 'INDEPENDENT_CUSTODY_REVIEW_REQUIRED' using errcode='23514';
  end if;

  if p_evidence_storage_path is not null and (
    split_part(p_evidence_storage_path,'/',1) <> p_recipient_id::text
    or not exists(
      select 1
      from storage.objects o
      where o.bucket_id='payment-custody-evidence'
        and o.name=p_evidence_storage_path
    )
  ) then
    raise exception 'CUSTODY_EVIDENCE_FILE_NOT_FOUND_OR_OUT_OF_SCOPE' using errcode='23514';
  end if;

  v_next_status := case p_decision
    when 'approve' then 'approved'
    when 'reject' then 'rejected'
    when 'needs_information' then 'needs_information'
    when 'suspend' then 'suspended'
  end;

  update public.payment_authorized_recipients
  set custody_review_status=v_next_status,
      custody_review_reference=btrim(p_evidence_reference),
      custody_review_note=btrim(p_decision_note),
      custody_reviewed_by=auth.uid(),
      custody_reviewed_at=now(),
      custody_verified_by=case when p_decision='approve' then auth.uid() else null end,
      custody_verified_at=case when p_decision='approve' then now() else null end,
      active=case when p_decision='approve' then active else false end,
      activated_by=case when p_decision='approve' then activated_by else null end,
      updated_by=auth.uid(),
      updated_at=now()
  where id=p_recipient_id;

  insert into private.payment_recipient_custody_events(
    recipient_id,actor_user_id,event_type,previous_status,new_status,
    evidence_reference,decision_note,evidence_storage_path
  )
  values(
    p_recipient_id,auth.uid(),v_next_status,v_recipient.custody_review_status,v_next_status,
    btrim(p_evidence_reference),btrim(p_decision_note),p_evidence_storage_path
  );

  return query select v_next_status,now();
end;
$function$;

drop function if exists public.admin_list_payment_recipient_custody();
create function public.admin_list_payment_recipient_custody()
returns table(
  recipient_id uuid,
  display_name text,
  channel text,
  bank_name text,
  account_holder text,
  custody_model text,
  custody_owner_legal_name text,
  custody_partner_name text,
  custody_authorization_reference text,
  custody_created_by uuid,
  custody_verified_by uuid,
  custody_verified_at timestamptz,
  active boolean,
  verified_at timestamptz,
  custody_principal_legal_name text,
  custody_review_status text,
  custody_review_reference text,
  custody_review_note text,
  custody_reviewed_by uuid,
  custody_reviewed_at timestamptz
)
language plpgsql
security definer
set search_path=''
as $function$
begin
  perform public.assert_payment_admin();
  return query
  select r.id,r.display_name,r.channel,r.bank_name,r.account_holder,r.custody_model,
    r.custody_owner_legal_name,r.custody_partner_name,r.custody_authorization_reference,
    r.custody_created_by,r.custody_verified_by,r.custody_verified_at,r.active,r.verified_at,
    r.custody_principal_legal_name,r.custody_review_status,r.custody_review_reference,
    r.custody_review_note,r.custody_reviewed_by,r.custody_reviewed_at
  from public.payment_authorized_recipients r
  where r.archived_at is null
  order by case r.custody_review_status
    when 'pending_review' then 0
    when 'needs_information' then 1
    when 'approved' then 2
    when 'rejected' then 3
    when 'suspended' then 4
    else 5
  end,r.sort_order,r.created_at desc;
end;
$function$;

create or replace function public.admin_list_payment_recipient_custody_events(p_recipient_id uuid)
returns table(
  event_id uuid,
  actor_user_id uuid,
  event_type text,
  previous_status text,
  new_status text,
  evidence_reference text,
  decision_note text,
  evidence_storage_path text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path=''
as $function$
begin
  perform public.assert_payment_admin();
  if not exists(
    select 1 from public.payment_authorized_recipients where id=p_recipient_id
  ) then
    raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002';
  end if;

  return query
  select e.id,e.actor_user_id,e.event_type,e.previous_status,e.new_status,
    e.evidence_reference,e.decision_note,e.evidence_storage_path,e.created_at
  from private.payment_recipient_custody_events e
  where e.recipient_id=p_recipient_id
  order by e.created_at desc
  limit 50;
end;
$function$;

revoke all on function public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) from public,anon;
revoke all on function public.admin_review_payment_recipient_custody(uuid,text,text,text,text) from public,anon;
revoke all on function public.admin_list_payment_recipient_custody() from public,anon;
revoke all on function public.admin_list_payment_recipient_custody_events(uuid) from public,anon;

grant execute on function public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) to authenticated;
grant execute on function public.admin_review_payment_recipient_custody(uuid,text,text,text,text) to authenticated;
grant execute on function public.admin_list_payment_recipient_custody() to authenticated;
grant execute on function public.admin_list_payment_recipient_custody_events(uuid) to authenticated;

commit;
