-- Configurable administrative workflow for official AgriLink payment recipients.
-- Safety invariants (independent creator, verifier and activator) remain mandatory
-- and cannot be weakened from the UI.

create table if not exists public.payment_recipient_workflow_settings (
  singleton boolean primary key default true check (singleton),
  verification_method text not null default 'manual_review'
    check (verification_method in ('manual_review')),
  require_verification_reference boolean not null default true,
  auto_check_duplicate_identifiers boolean not null default true,
  auto_normalize_identifiers boolean not null default true,
  require_independent_creator_verifier_activator boolean not null default true
    check (require_independent_creator_verifier_activator),
  required_distinct_actors smallint not null default 3
    check (required_distinct_actors = 3),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

insert into public.payment_recipient_workflow_settings(singleton)
values (true) on conflict (singleton) do nothing;

alter table public.payment_authorized_recipients
  add column if not exists verification_reference text,
  add column if not exists verification_method text not null default 'manual_review';

alter table public.payment_recipient_workflow_settings enable row level security;
revoke all on public.payment_recipient_workflow_settings from public, anon, authenticated;
grant select, insert, update, delete on public.payment_recipient_workflow_settings to service_role;

create or replace function public.admin_get_payment_recipient_workflow_settings()
returns table (
  verification_method text,
  require_verification_reference boolean,
  auto_check_duplicate_identifiers boolean,
  auto_normalize_identifiers boolean,
  require_independent_creator_verifier_activator boolean,
  required_distinct_actors smallint,
  updated_at timestamptz,
  updated_by uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_payment_admin();
  return query
    select s.verification_method, s.require_verification_reference,
      s.auto_check_duplicate_identifiers, s.auto_normalize_identifiers,
      s.require_independent_creator_verifier_activator, s.required_distinct_actors,
      s.updated_at, s.updated_by
    from public.payment_recipient_workflow_settings s
    where s.singleton = true;
end;
$$;

create or replace function public.admin_update_payment_recipient_workflow_settings(
  p_require_verification_reference boolean,
  p_auto_check_duplicate_identifiers boolean,
  p_auto_normalize_identifiers boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_payment_admin();
  update public.payment_recipient_workflow_settings
  set require_verification_reference = coalesce(p_require_verification_reference, true),
      auto_check_duplicate_identifiers = coalesce(p_auto_check_duplicate_identifiers, true),
      auto_normalize_identifiers = coalesce(p_auto_normalize_identifiers, true),
      updated_at = now(),
      updated_by = auth.uid()
  where singleton = true;

  insert into public.audit_logs(user_id, action, event_type, details)
  values (
    auth.uid(),
    'payment_recipient.workflow_settings_updated',
    'PAYMENT_RECIPIENT_WORKFLOW_SETTINGS_UPDATED',
    jsonb_build_object(
      'require_verification_reference', p_require_verification_reference,
      'auto_check_duplicate_identifiers', p_auto_check_duplicate_identifiers,
      'auto_normalize_identifiers', p_auto_normalize_identifiers,
      'required_distinct_actors', 3,
      'verification_method', 'manual_review'
    )
  );
  return true;
end;
$$;

create or replace function public.admin_verify_payment_recipient(
  p_recipient_id uuid,
  p_verification_reference text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rec public.payment_authorized_recipients%rowtype;
  v_require_reference boolean;
  v_reference text;
begin
  perform public.assert_payment_admin();

  select coalesce(s.require_verification_reference, true)
    into v_require_reference
  from public.payment_recipient_workflow_settings s
  where s.singleton = true;

  v_reference := nullif(btrim(p_verification_reference), '');
  if coalesce(v_require_reference, true) and v_reference is null then
    raise exception 'VERIFICATION_REFERENCE_REQUIRED' using errcode = '22023';
  end if;

  select * into v_rec
  from public.payment_authorized_recipients
  where id = p_recipient_id and archived_at is null
  for update;

  if not found then
    raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_rec.created_by is null then
    raise exception 'CREATOR_NOT_RECORDED_RECREATE_REQUIRED' using errcode = '22023';
  end if;
  if v_rec.created_by = auth.uid() then
    raise exception 'SEPARATION_OF_DUTIES_REQUIRED' using errcode = '42501';
  end if;

  update public.payment_authorized_recipients
  set verified_at = now(),
      verified_by = auth.uid(),
      verification_reference = v_reference,
      verification_method = 'manual_review',
      active = false,
      activated_by = null,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_recipient_id;

  insert into public.audit_logs(user_id, action, event_type, details)
  values (
    auth.uid(),
    'payment_recipient.verified',
    'PAYMENT_RECIPIENT_VERIFIED',
    jsonb_build_object(
      'recipient_id', p_recipient_id,
      'created_by', v_rec.created_by,
      'verification_method', 'manual_review',
      'verification_reference_present', v_reference is not null
    )
  );
  return true;
end;
$$;

revoke all on function public.admin_get_payment_recipient_workflow_settings() from public, anon;
revoke all on function public.admin_update_payment_recipient_workflow_settings(boolean, boolean, boolean) from public, anon;
revoke all on function public.admin_verify_payment_recipient(uuid, text) from public, anon;
grant execute on function public.admin_get_payment_recipient_workflow_settings() to authenticated;
grant execute on function public.admin_update_payment_recipient_workflow_settings(boolean, boolean, boolean) to authenticated;
grant execute on function public.admin_verify_payment_recipient(uuid, text) to authenticated;
