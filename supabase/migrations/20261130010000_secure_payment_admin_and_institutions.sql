-- Secure AgriLink financial administration and institution catalogue.
-- This migration is intentionally branch-only until reviewed and explicitly deployed.

create table if not exists public.payment_institutions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and length(code) between 2 and 40),
  name text not null check (length(btrim(name)) between 2 and 140),
  institution_type text not null check (institution_type in ('bank','mobile_money','payment_provider')),
  active boolean not null default true,
  sort_order integer not null default 100,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.payment_institutions enable row level security;
revoke all on public.payment_institutions from anon, authenticated;

insert into public.payment_institutions(code,name,institution_type,sort_order)
values
 ('BIC','Banco BIC','bank',10),
 ('BFA','Banco de Fomento Angola','bank',20),
 ('BAI','Banco Angolano de Investimentos','bank',30),
 ('UNITEL_MONEY','Unitel Money','mobile_money',40)
on conflict (code) do update
set name=excluded.name,institution_type=excluded.institution_type,updated_at=now();

alter table public.payment_authorized_recipients
  add column if not exists institution_id uuid references public.payment_institutions(id),
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists activated_by uuid references auth.users(id);

-- Recover creator only from an explicit creation audit event. Unknown creators remain NULL.
update public.payment_authorized_recipients r
set created_by = (
  select al.user_id
  from public.audit_logs al
  where al.event_type='PAYMENT_RECIPIENT_CREATED'
    and al.details->>'recipient_id'=r.id::text
    and al.user_id is not null
  order by al.log_time asc nulls last
  limit 1
)
where r.created_by is null
  and exists (
    select 1 from public.audit_logs al
    where al.event_type='PAYMENT_RECIPIENT_CREATED'
      and al.details->>'recipient_id'=r.id::text
      and al.user_id is not null
  );

update public.payment_authorized_recipients r
set institution_id=i.id
from public.payment_institutions i
where r.institution_id is null
  and upper(coalesce(r.bank_name,''))=i.code;

create or replace function public.assert_payment_admin()
returns void language plpgsql stable
set search_path=''
as $$
begin
  if auth.uid() is null
     or not public.has_admin_permission(auth.uid(),'manage_payments'::public.admin_permission) then
    raise exception 'PAYMENT_ADMIN_REQUIRED' using errcode='42501';
  end if;
end;
$$;
revoke all on function public.assert_payment_admin() from public, anon;
grant execute on function public.assert_payment_admin() to authenticated;

create or replace function public.admin_list_payment_institutions()
returns table(id uuid,code text,name text,institution_type text,active boolean,sort_order integer,archived_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
  perform public.assert_payment_admin();
  return query select i.id,i.code,i.name,i.institution_type,i.active,i.sort_order,i.archived_at
  from public.payment_institutions i
  order by (i.archived_at is not null),i.sort_order,i.name;
end;
$$;

create or replace function public.admin_create_payment_institution(
  p_code text,p_name text,p_institution_type text,p_sort_order integer default 100
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid; v_code text;
begin
  perform public.assert_payment_admin();
  v_code:=upper(regexp_replace(btrim(coalesce(p_code,'')),'[^A-Za-z0-9_]+','_','g'));
  if length(v_code) not between 2 and 40
     or nullif(btrim(p_name),'') is null
     or p_institution_type not in ('bank','mobile_money','payment_provider') then
    raise exception 'INVALID_INSTITUTION_DATA' using errcode='22023';
  end if;
  insert into public.payment_institutions(code,name,institution_type,sort_order)
  values(v_code,btrim(p_name),p_institution_type,greatest(coalesce(p_sort_order,100),0))
  returning id into v_id;
  insert into public.audit_logs(user_id,action,event_type,details)
  values(auth.uid(),'payment_institution.created','PAYMENT_INSTITUTION_CREATED',
    jsonb_build_object('institution_id',v_id,'code',v_code));
  return v_id;
end;
$$;

create or replace function public.admin_update_payment_institution(
  p_institution_id uuid,p_code text,p_name text,p_institution_type text,p_sort_order integer default 100
) returns boolean language plpgsql security definer set search_path=''
as $$
declare v_code text;
begin
  perform public.assert_payment_admin();
  v_code:=upper(regexp_replace(btrim(coalesce(p_code,'')),'[^A-Za-z0-9_]+','_','g'));
  if length(v_code) not between 2 and 40
     or nullif(btrim(p_name),'') is null
     or p_institution_type not in ('bank','mobile_money','payment_provider') then
    raise exception 'INVALID_INSTITUTION_DATA' using errcode='22023';
  end if;
  update public.payment_institutions
  set code=v_code,name=btrim(p_name),institution_type=p_institution_type,
      sort_order=greatest(coalesce(p_sort_order,100),0),updated_at=now()
  where id=p_institution_id and archived_at is null;
  if not found then raise exception 'INSTITUTION_NOT_FOUND' using errcode='P0002'; end if;
  insert into public.audit_logs(user_id,action,event_type,details)
  values(auth.uid(),'payment_institution.updated','PAYMENT_INSTITUTION_UPDATED',
    jsonb_build_object('institution_id',p_institution_id,'code',v_code));
  return true;
end;
$$;

create or replace function public.admin_archive_payment_institution(p_institution_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  perform public.assert_payment_admin();
  if exists(select 1 from public.payment_authorized_recipients r
    where r.institution_id=p_institution_id and r.archived_at is null) then
    raise exception 'INSTITUTION_HAS_LIVE_RECIPIENTS' using errcode='23503';
  end if;
  update public.payment_institutions set active=false,archived_at=now(),updated_at=now()
  where id=p_institution_id and archived_at is null;
  if not found then raise exception 'INSTITUTION_NOT_FOUND' using errcode='P0002'; end if;
  insert into public.audit_logs(user_id,action,event_type,details)
  values(auth.uid(),'payment_institution.archived','PAYMENT_INSTITUTION_ARCHIVED',
    jsonb_build_object('institution_id',p_institution_id));
  return true;
end;
$$;

create or replace function public.admin_list_payment_recipients()
returns table(id uuid,display_name text,channel text,bank_name text,account_identifier text,account_holder text,instructions text,currency text,active boolean,verified_at timestamptz,verified_by uuid,max_amount numeric,sort_order integer,archived_at timestamptz,created_at timestamptz,updated_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
  perform public.assert_payment_admin();
  return query select r.id,r.display_name,r.channel,r.bank_name,r.account_identifier,r.account_holder,r.instructions,r.currency,r.active,r.verified_at,r.verified_by,r.max_amount,r.sort_order,r.archived_at,r.created_at,r.updated_at
  from public.payment_authorized_recipients r
  order by (r.archived_at is not null),r.sort_order,r.created_at desc;
end;
$$;

create or replace function public.admin_create_payment_recipient(
 p_display_name text,p_channel text,p_account_identifier text,p_account_holder text,
 p_bank_name text default null,p_instructions text default null,p_max_amount numeric default null,p_sort_order integer default 100
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid;
begin
 perform public.assert_payment_admin();
 if p_channel not in ('bank_transfer','multicaixa_express','unitel_money','afrimoney','paypay')
 or nullif(btrim(p_display_name),'') is null
 or nullif(btrim(p_account_identifier),'') is null
 or nullif(btrim(p_account_holder),'') is null then
  raise exception 'INVALID_ACCOUNT_DATA' using errcode='22023';
 end if;
 if p_max_amount is not null and p_max_amount<=0 then raise exception 'INVALID_MAX_AMOUNT' using errcode='22023'; end if;
 if nullif(btrim(p_bank_name),'') is null or not exists(
   select 1 from public.payment_institutions i
   where i.code=upper(btrim(p_bank_name)) and i.active and i.archived_at is null
 ) then raise exception 'ACTIVE_INSTITUTION_REQUIRED' using errcode='22023'; end if;
 insert into public.payment_authorized_recipients(
  display_name,channel,account_identifier,account_holder,bank_name,instructions,currency,
  active,verified_at,verified_by,max_amount,sort_order,updated_by,created_by,activated_by,institution_id
 )
 values(
  btrim(p_display_name),p_channel,btrim(p_account_identifier),btrim(p_account_holder),
  nullif(btrim(p_bank_name),''),nullif(btrim(p_instructions),''),'AOA',
  false,null,null,p_max_amount,greatest(coalesce(p_sort_order,100),0),auth.uid(),auth.uid(),null,
  (select i.id from public.payment_institutions i where i.code=upper(coalesce(btrim(p_bank_name),'')) and i.archived_at is null limit 1)
 ) returning id into v_id;
 insert into public.audit_logs(user_id,action,event_type,details)
 values(auth.uid(),'payment_recipient.created','PAYMENT_RECIPIENT_CREATED',
  jsonb_build_object('recipient_id',v_id,'channel',p_channel));
 return v_id;
end;
$$;

create or replace function public.admin_update_payment_recipient(
 p_recipient_id uuid,p_display_name text,p_channel text,p_account_identifier text,p_account_holder text,
 p_bank_name text default null,p_instructions text default null,p_max_amount numeric default null,p_sort_order integer default 100
) returns boolean language plpgsql security definer set search_path=''
as $$
declare v_before public.payment_authorized_recipients%rowtype; v_sensitive boolean;
begin
 perform public.assert_payment_admin();
 if p_channel not in ('bank_transfer','multicaixa_express','unitel_money','afrimoney','paypay')
 or nullif(btrim(p_display_name),'') is null or nullif(btrim(p_account_identifier),'') is null
 or nullif(btrim(p_account_holder),'') is null then raise exception 'INVALID_ACCOUNT_DATA' using errcode='22023'; end if;
 if p_max_amount is not null and p_max_amount<=0 then raise exception 'INVALID_MAX_AMOUNT' using errcode='22023'; end if;
 if nullif(btrim(p_bank_name),'') is null or not exists(
   select 1 from public.payment_institutions i
   where i.code=upper(btrim(p_bank_name)) and i.active and i.archived_at is null
 ) then raise exception 'ACTIVE_INSTITUTION_REQUIRED' using errcode='22023'; end if;
 select * into v_before from public.payment_authorized_recipients
 where id=p_recipient_id and archived_at is null for update;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
 v_sensitive:=v_before.channel is distinct from p_channel
  or v_before.account_identifier is distinct from btrim(p_account_identifier)
  or v_before.account_holder is distinct from btrim(p_account_holder)
  or v_before.bank_name is distinct from nullif(btrim(p_bank_name),'');
 update public.payment_authorized_recipients set
  display_name=btrim(p_display_name),channel=p_channel,account_identifier=btrim(p_account_identifier),
  account_holder=btrim(p_account_holder),bank_name=nullif(btrim(p_bank_name),''),
  institution_id=(select i.id from public.payment_institutions i where i.code=upper(coalesce(btrim(p_bank_name),'')) and i.archived_at is null limit 1),
  instructions=nullif(btrim(p_instructions),''),max_amount=p_max_amount,
  sort_order=greatest(coalesce(p_sort_order,100),0),
  active=case when v_sensitive then false else active end,
  verified_at=case when v_sensitive then null else verified_at end,
  verified_by=case when v_sensitive then null else verified_by end,
  activated_by=case when v_sensitive then null else activated_by end,
  updated_by=auth.uid(),updated_at=now()
 where id=p_recipient_id;
 insert into public.audit_logs(user_id,action,event_type,details)
 values(auth.uid(),'payment_recipient.updated','PAYMENT_RECIPIENT_UPDATED',
  jsonb_build_object('recipient_id',p_recipient_id,'sensitive_change',v_sensitive));
 return true;
end;
$$;

create or replace function public.admin_verify_payment_recipient(p_recipient_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_rec public.payment_authorized_recipients%rowtype;
begin
 perform public.assert_payment_admin();
 select * into v_rec from public.payment_authorized_recipients
 where id=p_recipient_id and archived_at is null for update;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_rec.created_by is null then raise exception 'CREATOR_NOT_RECORDED_RECREATE_REQUIRED' using errcode='22023'; end if;
 if v_rec.created_by=auth.uid() then raise exception 'SEPARATION_OF_DUTIES_REQUIRED' using errcode='42501'; end if;
 update public.payment_authorized_recipients
 set verified_at=now(),verified_by=auth.uid(),active=false,activated_by=null,
     updated_by=auth.uid(),updated_at=now()
 where id=p_recipient_id;
 insert into public.audit_logs(user_id,action,event_type,details)
 values(auth.uid(),'payment_recipient.verified','PAYMENT_RECIPIENT_VERIFIED',
  jsonb_build_object('recipient_id',p_recipient_id,'created_by',v_rec.created_by));
 return true;
end;
$$;

create or replace function public.admin_set_payment_recipient_active(p_recipient_id uuid,p_active boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_rec public.payment_authorized_recipients%rowtype;
begin
 perform public.assert_payment_admin();
 select * into v_rec from public.payment_authorized_recipients
 where id=p_recipient_id and archived_at is null for update;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
 if p_active then
  if v_rec.verified_at is null or v_rec.verified_by is null then raise exception 'RECIPIENT_MUST_BE_VERIFIED' using errcode='22023'; end if;
  if v_rec.created_by is null or v_rec.created_by=auth.uid() or v_rec.verified_by=auth.uid()
     or v_rec.created_by=v_rec.verified_by then raise exception 'SEPARATION_OF_DUTIES_REQUIRED' using errcode='42501'; end if;
 end if;
 update public.payment_authorized_recipients
 set active=p_active,activated_by=case when p_active then auth.uid() else null end,
     updated_by=auth.uid(),updated_at=now()
 where id=p_recipient_id;
 insert into public.audit_logs(user_id,action,event_type,details)
 values(auth.uid(),case when p_active then 'payment_recipient.activated' else 'payment_recipient.deactivated' end,
  case when p_active then 'PAYMENT_RECIPIENT_ACTIVATED' else 'PAYMENT_RECIPIENT_DEACTIVATED' end,
  jsonb_build_object('recipient_id',p_recipient_id,'activated_by',case when p_active then auth.uid() else null end));
 return true;
end;
$$;

create or replace function public.admin_archive_payment_recipient(p_recipient_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
 perform public.assert_payment_admin();
 update public.payment_authorized_recipients
 set active=false,activated_by=null,archived_at=now(),updated_by=auth.uid(),updated_at=now()
 where id=p_recipient_id and archived_at is null;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
 insert into public.audit_logs(user_id,action,event_type,details)
 values(auth.uid(),'payment_recipient.archived','PAYMENT_RECIPIENT_ARCHIVED',jsonb_build_object('recipient_id',p_recipient_id));
 return true;
end;
$$;

create or replace function public.admin_list_payment_recipient_audit(
 p_recipient_id uuid default null,p_limit integer default 50
) returns table(id uuid,actor_id uuid,actor_name text,action text,event_type text,occurred_at timestamptz,details jsonb)
language plpgsql stable security definer set search_path=''
as $$
begin
 perform public.assert_payment_admin();
 return query select al.id,al.user_id,coalesce(u.full_name,'Administrador'),al.action,al.event_type,
  coalesce(al.log_time,now()),al.details
 from public.audit_logs al left join public.users u on u.id=al.user_id
 where al.event_type like 'PAYMENT_RECIPIENT_%'
  and (p_recipient_id is null or al.details->>'recipient_id'=p_recipient_id::text)
 order by al.log_time desc nulls last limit greatest(1,least(coalesce(p_limit,50),200));
end;
$$;

revoke all on function public.admin_list_payment_institutions() from public,anon;
revoke all on function public.admin_create_payment_institution(text,text,text,integer) from public,anon;
revoke all on function public.admin_update_payment_institution(uuid,text,text,text,integer) from public,anon;
revoke all on function public.admin_archive_payment_institution(uuid) from public,anon;
revoke all on function public.admin_list_payment_recipients() from public,anon;
revoke all on function public.admin_create_payment_recipient(text,text,text,text,text,text,numeric,integer) from public,anon;
revoke all on function public.admin_update_payment_recipient(uuid,text,text,text,text,text,text,numeric,integer) from public,anon;
revoke all on function public.admin_verify_payment_recipient(uuid) from public,anon;
revoke all on function public.admin_set_payment_recipient_active(uuid,boolean) from public,anon;
revoke all on function public.admin_archive_payment_recipient(uuid) from public,anon;
revoke all on function public.admin_list_payment_recipient_audit(uuid,integer) from public,anon;
grant execute on function public.admin_list_payment_institutions() to authenticated;
grant execute on function public.admin_create_payment_institution(text,text,text,integer) to authenticated;
grant execute on function public.admin_update_payment_institution(uuid,text,text,text,integer) to authenticated;
grant execute on function public.admin_archive_payment_institution(uuid) to authenticated;
grant execute on function public.admin_list_payment_recipients() to authenticated;
grant execute on function public.admin_create_payment_recipient(text,text,text,text,text,text,numeric,integer) to authenticated;
grant execute on function public.admin_update_payment_recipient(uuid,text,text,text,text,text,text,numeric,integer) to authenticated;
grant execute on function public.admin_verify_payment_recipient(uuid) to authenticated;
grant execute on function public.admin_set_payment_recipient_active(uuid,boolean) to authenticated;
grant execute on function public.admin_archive_payment_recipient(uuid) to authenticated;
grant execute on function public.admin_list_payment_recipient_audit(uuid,integer) to authenticated;
