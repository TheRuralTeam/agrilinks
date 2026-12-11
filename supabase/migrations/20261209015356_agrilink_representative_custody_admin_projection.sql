begin;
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
revoke all on function public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) from public,anon;
revoke all on function public.admin_list_payment_recipient_custody() from public,anon;
grant execute on function public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) to authenticated;
grant execute on function public.admin_list_payment_recipient_custody() to authenticated;
commit;