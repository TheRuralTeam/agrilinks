create or replace function public.admin_list_payment_recipient_custody()
returns table(
 recipient_id uuid,display_name text,channel text,bank_name text,account_holder text,
 custody_model text,custody_owner_legal_name text,custody_partner_name text,
 custody_authorization_reference text,custody_created_by uuid,custody_verified_by uuid,
 custody_verified_at timestamptz,active boolean,verified_at timestamptz
)
language plpgsql security definer set search_path=''
as $$
begin
 perform public.assert_payment_admin();
 return query
 select r.id,r.display_name,r.channel,r.bank_name,r.account_holder,r.custody_model,
  r.custody_owner_legal_name,r.custody_partner_name,r.custody_authorization_reference,
  r.custody_created_by,r.custody_verified_by,r.custody_verified_at,r.active,r.verified_at
 from public.payment_authorized_recipients r
 where r.archived_at is null
 order by r.sort_order,r.created_at desc;
end $$;
revoke all on function public.admin_list_payment_recipient_custody() from public,anon;
grant execute on function public.admin_list_payment_recipient_custody() to authenticated;
