-- Model the BAI account holder as AgriLink's formally authorized collection representative.
-- The bank account holder remains unchanged; AgriLink is the represented principal.
begin;
alter table public.payment_authorized_recipients add column if not exists custody_principal_legal_name text;
alter table public.payment_authorized_recipients drop constraint if exists payment_authorized_recipients_custody_model_check, drop constraint if exists payment_authorized_recipients_custody_identity_check;
alter table public.payment_authorized_recipients add constraint payment_authorized_recipients_custody_model_check check (custody_model in ('unverified','agrilink_account','licensed_partner','authorized_representative'));
alter table public.payment_authorized_recipients add constraint payment_authorized_recipients_custody_identity_check check (
 (custody_model='unverified' and custody_verified_at is null)
 or (custody_model='agrilink_account' and nullif(btrim(custody_owner_legal_name),'') is not null and nullif(btrim(custody_authorization_reference),'') is not null)
 or (custody_model='licensed_partner' and nullif(btrim(custody_owner_legal_name),'') is not null and nullif(btrim(custody_partner_name),'') is not null and nullif(btrim(custody_authorization_reference),'') is not null)
 or (custody_model='authorized_representative' and nullif(btrim(custody_owner_legal_name),'') is not null and nullif(btrim(custody_principal_legal_name),'') is not null and nullif(btrim(custody_authorization_reference),'') is not null)
);
create or replace function public.admin_configure_payment_recipient_custody(p_recipient_id uuid,p_custody_model text,p_owner_legal_name text,p_partner_name text,p_authorization_reference text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.assert_payment_admin();
 if p_custody_model not in ('agrilink_account','licensed_partner','authorized_representative')
 or nullif(btrim(p_owner_legal_name),'') is null or nullif(btrim(p_authorization_reference),'') is null
 or (p_custody_model in ('licensed_partner','authorized_representative') and nullif(btrim(p_partner_name),'') is null) then
 raise exception 'INSTITUTIONAL_CUSTODY_DETAILS_REQUIRED' using errcode='22023'; end if;
 update public.payment_authorized_recipients set
 custody_model=p_custody_model,custody_owner_legal_name=btrim(p_owner_legal_name),
 custody_partner_name=case when p_custody_model in ('licensed_partner','authorized_representative') then btrim(p_partner_name) else null end,
 custody_principal_legal_name=case when p_custody_model='authorized_representative' then btrim(p_partner_name) else null end,
 custody_authorization_reference=btrim(p_authorization_reference),custody_created_by=auth.uid(),
 custody_verified_by=null,custody_verified_at=null,active=false,updated_at=now()
 where id=p_recipient_id;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
end; $$;
create or replace function public.admin_verify_payment_recipient_custody(p_recipient_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_recipient public.payment_authorized_recipients%rowtype;
begin
 perform public.assert_payment_admin();
 select * into v_recipient from public.payment_authorized_recipients where id=p_recipient_id for update;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_recipient.custody_model not in ('agrilink_account','licensed_partner','authorized_representative')
 or v_recipient.custody_created_by is null or v_recipient.custody_created_by=auth.uid()
 or nullif(btrim(v_recipient.custody_owner_legal_name),'') is null
 or nullif(btrim(v_recipient.custody_authorization_reference),'') is null
 or (v_recipient.custody_model='licensed_partner' and nullif(btrim(v_recipient.custody_partner_name),'') is null)
 or (v_recipient.custody_model='authorized_representative' and (nullif(btrim(v_recipient.custody_principal_legal_name),'') is null or v_recipient.custody_owner_legal_name is distinct from v_recipient.account_holder)) then
 raise exception 'INDEPENDENT_CUSTODY_REVIEW_REQUIRED' using errcode='23514'; end if;
 update public.payment_authorized_recipients set custody_verified_by=auth.uid(),custody_verified_at=now(),updated_at=now() where id=p_recipient_id;
end; $$;
create or replace function public.admin_list_payment_recipient_custody()
returns table(recipient_id uuid,display_name text,channel text,bank_name text,account_holder text,custody_model text,custody_owner_legal_name text,custody_partner_name text,custody_authorization_reference text,custody_created_by uuid,custody_verified_by uuid,custody_verified_at timestamptz,active boolean,verified_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 perform public.assert_payment_admin();
 return query select r.id,r.display_name,r.channel,r.bank_name,r.account_holder,r.custody_model,
  r.custody_owner_legal_name,coalesce(r.custody_principal_legal_name,r.custody_partner_name),r.custody_authorization_reference,
  r.custody_created_by,r.custody_verified_by,r.custody_verified_at,r.active,r.verified_at
 from public.payment_authorized_recipients r where r.archived_at is null order by r.sort_order,r.created_at desc;
end; $$;
do $$
declare r record; d text;
begin
 for r in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('get_marketplace_payment_recipients','create_authorized_recipient_payment_intent','get_marketplace_checkout_summary')
 loop
  d:=pg_get_functiondef(r.oid);
  d:=replace(d,$a$'agrilink_account','licensed_partner'$a$,$b$'agrilink_account','licensed_partner','authorized_representative'$b$);
  d:=replace(d,$a$'agrilink_account', 'licensed_partner'$a$,$b$'agrilink_account', 'licensed_partner', 'authorized_representative'$b$);
  d:=replace(d,$a$r.custody_model <> 'licensed_partner'$a$,$b$r.custody_model not in ('licensed_partner','authorized_representative')$b$);
  d:=replace(d,$a$and nullif(btrim(r.custody_authorization_reference), '') is not null$a$,$b$and nullif(btrim(r.custody_authorization_reference), '') is not null
      and (r.custody_model <> 'authorized_representative' or nullif(btrim(r.custody_principal_legal_name), '') is not null)$b$);
  execute d;
 end loop;
end; $$;
revoke all on function public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) from public,anon;
revoke all on function public.admin_verify_payment_recipient_custody(uuid) from public,anon;
revoke all on function public.admin_list_payment_recipient_custody() from public,anon;
grant execute on function public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) to authenticated;
grant execute on function public.admin_verify_payment_recipient_custody(uuid) to authenticated;
grant execute on function public.admin_list_payment_recipient_custody() to authenticated;
commit;
