-- Safe readback for a user's own payout destination.
-- Never return raw account identifiers or BIC/branch data to the profile UI.
create or replace function public.get_my_marketplace_payout_beneficiary_status_v2()
returns table (
  id uuid,
  account_holder text,
  masked_account_label text,
  status text,
  rejection_reason text,
  verified_at timestamptz,
  created_at timestamptz,
  bank_name text,
  account_identifier_type text
)
language plpgsql
security definer
stable
set search_path = ''
as $status$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  return query
  select b.id,b.account_holder,b.masked_account_label,b.status,
         b.rejection_reason,b.verified_at,b.created_at,
         d.bank_name,d.account_identifier_type
  from public.marketplace_payout_beneficiaries b
  left join private.marketplace_payout_beneficiary_details d
    on d.beneficiary_id=b.id
  where b.user_id=v_user_id and b.channel='bank_transfer'
  order by b.created_at desc
  limit 1;
end;
$status$;

revoke all on function public.get_my_marketplace_payout_beneficiary_status_v2() from public,anon;
grant execute on function public.get_my_marketplace_payout_beneficiary_status_v2() to authenticated;
