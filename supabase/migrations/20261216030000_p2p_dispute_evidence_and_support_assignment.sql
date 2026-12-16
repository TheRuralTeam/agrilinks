begin;

alter table public.p2p_disputes
  add column if not exists assigned_to uuid references auth.users(id) on delete set null,
  add column if not exists assigned_at timestamptz,
  add column if not exists assigned_by uuid references auth.users(id) on delete set null,
  add column if not exists assignment_note text;

create index if not exists idx_p2p_disputes_assigned_queue
  on public.p2p_disputes (assigned_to, status, updated_at desc);

create table if not exists public.p2p_dispute_evidence (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references public.p2p_disputes(id) on delete cascade,
  p2p_order_id uuid not null references public.p2p_orders(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  evidence_type text not null check (evidence_type in ('buyer_reaffirmation', 'beneficiary_statement')),
  object_path text not null unique,
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  note text,
  created_at timestamptz not null default now(),
  constraint p2p_dispute_evidence_note_length check (note is null or length(note) <= 1000)
);

create index if not exists idx_p2p_dispute_evidence_dispute_created
  on public.p2p_dispute_evidence (dispute_id, created_at desc);

alter table public.p2p_dispute_evidence enable row level security;
revoke all on public.p2p_dispute_evidence from public, anon, authenticated;
grant select on public.p2p_dispute_evidence to authenticated;

drop policy if exists "P2P dispute evidence visible to participants and assigned support" on public.p2p_dispute_evidence;
create policy "P2P dispute evidence visible to participants and assigned support"
on public.p2p_dispute_evidence
for select
to authenticated
using (
  exists (
    select 1
    from public.p2p_disputes d
    join public.p2p_orders o on o.id = d.p2p_order_id
    left join public.p2p_beneficiaries b on b.id = o.beneficiary_id
    where d.id = p2p_dispute_evidence.dispute_id
      and (
        o.buyer_id = (select auth.uid())
        or b.user_id = (select auth.uid())
        or d.assigned_to = (select auth.uid())
        or public.is_root_admin((select auth.uid()))
        or public.has_admin_permission((select auth.uid()), 'manage_support'::public.admin_permission)
      )
  )
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'p2p-dispute-evidence',
  'p2p-dispute-evidence',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "P2P dispute participants upload own evidence" on storage.objects;
create policy "P2P dispute participants upload own evidence"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'p2p-dispute-evidence'
  and (storage.foldername(name))[2] = (select auth.uid())::text
  and name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[A-Za-z0-9][A-Za-z0-9._-]{0,120}[.](pdf|jpg|jpeg|png|webp)$'
  and exists (
    select 1
    from public.p2p_disputes d
    join public.p2p_orders o on o.id = d.p2p_order_id
    left join public.p2p_beneficiaries b on b.id = o.beneficiary_id
    where d.id::text = (storage.foldername(name))[1]
      and d.status in ('open', 'under_review')
      and (
        (o.buyer_id = (select auth.uid()))
        or (b.user_id = (select auth.uid()))
      )
  )
);

drop policy if exists "P2P dispute evidence readable by authorized case actors" on storage.objects;
create policy "P2P dispute evidence readable by authorized case actors"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'p2p-dispute-evidence'
  and exists (
    select 1
    from public.p2p_dispute_evidence e
    join public.p2p_disputes d on d.id = e.dispute_id
    join public.p2p_orders o on o.id = e.p2p_order_id
    left join public.p2p_beneficiaries b on b.id = o.beneficiary_id
    where e.object_path = storage.objects.name
      and (
        o.buyer_id = (select auth.uid())
        or b.user_id = (select auth.uid())
        or d.assigned_to = (select auth.uid())
        or public.is_root_admin((select auth.uid()))
        or public.has_admin_permission((select auth.uid()), 'manage_support'::public.admin_permission)
      )
  )
);

create or replace function public.submit_p2p_dispute_evidence(
  p_dispute_id uuid,
  p_evidence_type text,
  p_object_path text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_dispute public.p2p_disputes%rowtype;
  v_order public.p2p_orders%rowtype;
  v_beneficiary_user uuid;
  v_evidence_id uuid;
  v_expected_mime text;
begin
  if v_user is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_evidence_type is null
    or p_mime_type is null
    or p_evidence_type not in ('buyer_reaffirmation', 'beneficiary_statement')
    or p_mime_type not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
    or p_file_size_bytes is null or p_file_size_bytes < 1 or p_file_size_bytes > 10485760
    or nullif(btrim(p_object_path), '') is null
    or (p_note is not null and length(p_note) > 1000) then
    raise exception 'P2P_DISPUTE_EVIDENCE_INVALID';
  end if;

  select * into v_dispute
  from public.p2p_disputes d
  where d.id = p_dispute_id
  for update;
  if not found then raise exception 'P2P_DISPUTE_NOT_FOUND'; end if;
  if v_dispute.status not in ('open', 'under_review') then
    raise exception 'P2P_DISPUTE_NOT_ACCEPTING_EVIDENCE';
  end if;

  select * into v_order
  from public.p2p_orders o
  where o.id = v_dispute.p2p_order_id
  for share;
  if not found then raise exception 'P2P_ORDER_NOT_FOUND'; end if;

  select b.user_id into v_beneficiary_user
  from public.p2p_beneficiaries b
  where b.id = v_order.beneficiary_id;

  if p_evidence_type = 'buyer_reaffirmation' and v_order.buyer_id is distinct from v_user then
    raise exception 'P2P_BUYER_ONLY_EVIDENCE';
  end if;
  if p_evidence_type = 'beneficiary_statement' and v_beneficiary_user is distinct from v_user then
    raise exception 'P2P_BENEFICIARY_ONLY_EVIDENCE';
  end if;

  if p_object_path !~ (
    '^' || p_dispute_id::text || '/' || v_user::text || '/[A-Za-z0-9][A-Za-z0-9._-]{0,120}[.](pdf|jpg|jpeg|png|webp)$'
  ) then
    raise exception 'P2P_DISPUTE_EVIDENCE_PATH_INVALID';
  end if;

  select lower(coalesce(o.metadata->>'mimetype', ''))
  into v_expected_mime
  from storage.objects o
  where o.bucket_id = 'p2p-dispute-evidence'
    and o.name = p_object_path;
  if not found or v_expected_mime is distinct from p_mime_type then
    raise exception 'P2P_DISPUTE_EVIDENCE_UPLOAD_REQUIRED';
  end if;

  insert into public.p2p_dispute_evidence (
    dispute_id, p2p_order_id, uploaded_by, evidence_type,
    object_path, mime_type, file_size_bytes, note
  ) values (
    v_dispute.id, v_order.id, v_user, p_evidence_type,
    p_object_path, p_mime_type, p_file_size_bytes, nullif(btrim(p_note), '')
  ) returning id into v_evidence_id;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    v_order.id,
    case when p_evidence_type = 'buyer_reaffirmation'
      then 'p2p.dispute.buyer_reaffirmation_submitted'
      else 'p2p.dispute.beneficiary_statement_submitted' end,
    v_order.status,
    v_order.status,
    v_user,
    jsonb_build_object(
      'dispute_id', v_dispute.id,
      'evidence_id', v_evidence_id,
      'evidence_type', p_evidence_type,
      'mime_type', p_mime_type,
      'file_size_bytes', p_file_size_bytes
    )
  );

  update public.p2p_disputes
  set updated_at = now()
  where id = v_dispute.id;

  return v_evidence_id;
end;
$function$;

revoke all on function public.submit_p2p_dispute_evidence(uuid, text, text, text, bigint, text) from public, anon;
grant execute on function public.submit_p2p_dispute_evidence(uuid, text, text, text, bigint, text) to authenticated;

create or replace function public.assign_p2p_dispute_support(
  p_dispute_id uuid,
  p_agent_id uuid,
  p_assignment_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_dispute public.p2p_disputes%rowtype;
  v_can_manage boolean;
begin
  if v_user is null then raise exception 'AUTH_REQUIRED'; end if;
  if nullif(btrim(p_assignment_note), '') is null or length(p_assignment_note) > 1000 then
    raise exception 'P2P_SUPPORT_ASSIGNMENT_NOTE_REQUIRED';
  end if;

  v_can_manage := public.is_root_admin(v_user)
    or public.has_admin_permission(v_user, 'manage_support'::public.admin_permission);

  select * into v_dispute
  from public.p2p_disputes d
  where d.id = p_dispute_id
  for update;
  if not found then raise exception 'P2P_DISPUTE_NOT_FOUND'; end if;
  if v_dispute.status not in ('open', 'under_review') then
    raise exception 'P2P_DISPUTE_NOT_ASSIGNABLE';
  end if;

  if not v_can_manage then
    if p_agent_id is distinct from v_user or not public.is_support_agent(v_user) then
      raise exception 'P2P_SUPPORT_ASSIGNMENT_FORBIDDEN';
    end if;
    if v_dispute.assigned_to is not null and v_dispute.assigned_to is distinct from v_user then
      raise exception 'P2P_DISPUTE_ALREADY_ASSIGNED';
    end if;
  end if;

  if p_agent_id is not null and not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_agent_id and ur.role = 'support_agent'
  ) then
    raise exception 'P2P_SUPPORT_AGENT_REQUIRED';
  end if;

  update public.p2p_disputes
  set assigned_to = p_agent_id,
      assigned_at = case when p_agent_id is null then null else now() end,
      assigned_by = v_user,
      assignment_note = btrim(p_assignment_note),
      status = case when status = 'open' then 'under_review' else status end,
      updated_at = now()
  where id = v_dispute.id;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    v_dispute.p2p_order_id,
    case when p_agent_id is null then 'p2p.dispute.support_unassigned' else 'p2p.dispute.support_assigned' end,
    'disputed',
    'disputed',
    v_user,
    jsonb_build_object(
      'dispute_id', v_dispute.id,
      'dispute_status_from', v_dispute.status,
      'dispute_status_to', case when v_dispute.status = 'open' then 'under_review' else v_dispute.status end,
      'assigned_to', p_agent_id,
      'assignment_note', btrim(p_assignment_note)
    )
  );

  return v_dispute.id;
end;
$function$;

revoke all on function public.assign_p2p_dispute_support(uuid, uuid, text) from public, anon;
grant execute on function public.assign_p2p_dispute_support(uuid, uuid, text) to authenticated;

drop policy if exists "Assigned support agents can view P2P disputes" on public.p2p_disputes;
create policy "Assigned support agents can view P2P disputes"
on public.p2p_disputes
for select
to authenticated
using (
  assigned_to = (select auth.uid())
  and public.is_support_agent((select auth.uid()))
);

commit;
