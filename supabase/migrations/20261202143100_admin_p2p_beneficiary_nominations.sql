begin;

alter table public.p2p_beneficiary_applications
  add column if not exists invited_by uuid references auth.users(id) on delete restrict,
  add column if not exists user_consent_at timestamptz;

-- Existing applications remain without recorded consent unless the user
-- explicitly confirms them through submit_p2p_beneficiary_application().
-- Never infer legal/compliance consent from a row creation timestamp.

create or replace function public.enforce_p2p_application_compliance_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if new.invited_by is not null then
      if new.invited_by is distinct from auth.uid()
        or new.user_consent_at is not null
        or not (
          public.is_root_admin(auth.uid())
          or public.has_admin_permission(auth.uid(), 'manage_users'::public.admin_permission)
        ) then
        raise exception 'P2P_APPLICATION_INVITATION_ADMIN_REQUIRED';
      end if;
      return new;
    end if;

    if new.user_id is distinct from auth.uid()
      or new.user_consent_at is null
      or not public.is_p2p_manual_bank_enabled() then
      raise exception 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    end if;
    return new;
  end if;

  if new.invited_by is distinct from old.invited_by then
    raise exception 'P2P_APPLICATION_INVITER_IMMUTABLE';
  end if;
  if new.user_consent_at is distinct from old.user_consent_at then
    if old.user_consent_at is not null
      or new.user_consent_at is null
      or new.user_id is distinct from auth.uid()
      or new.invited_by is null then
      raise exception 'P2P_APPLICATION_CONSENT_MUST_BE_RECORDED_BY_USER';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_enforce_p2p_application_compliance_gate
  on public.p2p_beneficiary_applications;
create trigger trg_enforce_p2p_application_compliance_gate
before insert or update of invited_by, user_consent_at
on public.p2p_beneficiary_applications
for each row
execute function public.enforce_p2p_application_compliance_gate();

create or replace function public.enforce_p2p_application_consent_before_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'approved'
    and old.status is distinct from new.status
    and new.user_consent_at is null then
    raise exception 'P2P_APPLICATION_USER_CONSENT_REQUIRED';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_enforce_p2p_application_consent_before_approval
  on public.p2p_beneficiary_applications;
create trigger trg_enforce_p2p_application_consent_before_approval
before update of status on public.p2p_beneficiary_applications
for each row
execute function public.enforce_p2p_application_consent_before_approval();

revoke all on function public.enforce_p2p_application_compliance_gate()
  from public, anon, authenticated;
revoke all on function public.enforce_p2p_application_consent_before_approval()
  from public, anon, authenticated;

create or replace function public.admin_create_p2p_beneficiary_application(
  p_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_application_id uuid;
  v_legal_name text;
  v_phone text;
begin
  if auth.uid() is null or not (
    public.is_root_admin(auth.uid())
    or public.has_admin_permission(auth.uid(), 'manage_users'::public.admin_permission)
  ) then
    raise exception 'USER_ADMIN_REQUIRED';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'INVALID_P2P_CANDIDATE';
  end if;
  if exists (
    select 1 from public.p2p_beneficiaries beneficiary
    where beneficiary.user_id = p_user_id
  ) then
    raise exception 'P2P_BENEFICIARY_ALREADY_EXISTS';
  end if;
  if exists (
    select 1 from public.p2p_beneficiary_applications application
    where application.user_id = p_user_id
      and application.status in ('pending', 'under_review')
  ) then
    raise exception 'P2P_APPLICATION_ALREADY_PENDING';
  end if;

  select nullif(btrim(user_row.full_name), ''), nullif(btrim(user_row.phone), '')
  into v_legal_name, v_phone
  from public.users user_row
  where user_row.id = p_user_id;
  if not found or v_legal_name is null then
    raise exception 'P2P_CANDIDATE_PROFILE_INCOMPLETE';
  end if;

  insert into public.p2p_beneficiary_applications (
    user_id, legal_name, phone, requested_channels, notes, status, invited_by
  ) values (
    p_user_id, v_legal_name, v_phone, array['bank_transfer']::text[],
    'Convite iniciado pela administração; aguarda confirmação do utilizador.',
    'pending', auth.uid()
  )
  returning id into v_application_id;

  insert into public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  values (
    null, auth.uid(), 'beneficiary.application.invited',
    jsonb_build_object(
      'application_id', v_application_id,
      'user_id', p_user_id,
      'user_consent_required', true
    )
  );
  insert into public.notifications (user_id, type, title, message, metadata)
  values (
    p_user_id, 'p2p_beneficiary_invitation',
    'Convite para candidatura P2P',
    'A AgriLink iniciou uma candidatura preliminar para beneficiário P2P. Reveja e confirme os seus dados na área P2P; isto não activa pagamentos nem garante aprovação.',
    jsonb_build_object(
      'application_id', v_application_id,
      'path', '/pagamentos/p2p'
    )
  );
  return v_application_id;
end;
$function$;

revoke all on function public.admin_create_p2p_beneficiary_application(uuid)
  from public, anon;
grant execute on function public.admin_create_p2p_beneficiary_application(uuid)
  to authenticated;

create or replace function public.submit_p2p_beneficiary_application(
  p_legal_name text,
  p_phone text,
  p_requested_channels text[],
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_application public.p2p_beneficiary_applications%rowtype;
  v_application_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if nullif(btrim(p_legal_name), '') is null then
    raise exception 'LEGAL_NAME_REQUIRED';
  end if;
  if coalesce(array_length(p_requested_channels, 1), 0) = 0 then
    raise exception 'PAYMENT_CHANNEL_REQUIRED';
  end if;

  select * into v_application
  from public.p2p_beneficiary_applications application
  where application.user_id = auth.uid()
    and application.status in ('pending', 'under_review')
  order by application.created_at desc
  limit 1
  for update;

  if found then
    if v_application.invited_by is null or v_application.user_consent_at is not null then
      raise exception 'APPLICATION_ALREADY_PENDING';
    end if;
    update public.p2p_beneficiary_applications
    set legal_name = btrim(p_legal_name),
      phone = nullif(btrim(p_phone), ''),
      requested_channels = p_requested_channels,
      notes = nullif(btrim(p_notes), ''),
      user_consent_at = now(),
      updated_at = now()
    where id = v_application.id
    returning id into v_application_id;
    return v_application_id;
  end if;

  if not public.is_p2p_manual_bank_enabled() then
    raise exception 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  end if;
  insert into public.p2p_beneficiary_applications (
    user_id, legal_name, phone, requested_channels, notes, user_consent_at
  ) values (
    auth.uid(), btrim(p_legal_name), nullif(btrim(p_phone), ''),
    p_requested_channels, nullif(btrim(p_notes), ''), now()
  )
  returning id into v_application_id;
  return v_application_id;
end;
$function$;

revoke all on function public.submit_p2p_beneficiary_application(text, text, text[], text)
  from public, anon;
grant execute on function public.submit_p2p_beneficiary_application(text, text, text[], text)
  to authenticated;

commit;
