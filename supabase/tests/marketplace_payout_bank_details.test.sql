-- Owner-submitted payout bank coordinates remain private and require admin verification.
begin;

do $test$
declare
  v_supplier uuid := '51000000-0000-0000-0000-000000000001';
  v_driver uuid := '51000000-0000-0000-0000-000000000002';
  v_buyer uuid := '51000000-0000-0000-0000-000000000003';
  v_unverified uuid := '51000000-0000-0000-0000-000000000005';
  v_unverified_beneficiary uuid;
  v_admin uuid := '51000000-0000-0000-0000-000000000004';
  v_supplier_beneficiary uuid;
  v_supplier_replacement uuid;
  v_driver_beneficiary uuid;
  v_count integer;
  v_raw_account text;
begin
  insert into public.users(id,full_name,user_type,verified)
  values
    (v_supplier,'Fornecedor Sintético','agricultor',true),
    (v_driver,'Motorista Sintético','motorista',true),
    (v_buyer,'Comprador Sintético','comprador',true),
    (v_admin,'Administrador Financeiro Sintético','admin',true),
    (v_unverified,'Fornecedor Não Verificado','agricultor',false);

  if has_schema_privilege('anon','private','USAGE')
     or has_schema_privilege('authenticated','private','USAGE')
     or has_schema_privilege('service_role','private','USAGE')
     or has_table_privilege('anon','private.marketplace_payout_beneficiary_details','SELECT')
     or has_table_privilege('authenticated','private.marketplace_payout_beneficiary_details','SELECT')
     or has_table_privilege('service_role','private.marketplace_payout_beneficiary_details','SELECT')
     or has_table_privilege('anon','private.marketplace_payout_beneficiary_details','INSERT')
     or has_table_privilege('authenticated','private.marketplace_payout_beneficiary_details','INSERT')
     or has_table_privilege('service_role','private.marketplace_payout_beneficiary_details','INSERT')
     or has_table_privilege('anon','private.marketplace_payout_beneficiary_details','UPDATE')
     or has_table_privilege('authenticated','private.marketplace_payout_beneficiary_details','UPDATE')
     or has_table_privilege('service_role','private.marketplace_payout_beneficiary_details','UPDATE')
     or has_table_privilege('anon','private.marketplace_payout_beneficiary_details','DELETE')
     or has_table_privilege('authenticated','private.marketplace_payout_beneficiary_details','DELETE')
     or has_table_privilege('service_role','private.marketplace_payout_beneficiary_details','DELETE') then
    raise exception 'Raw payout bank coordinates must not be directly accessible through database API roles';
  end if;

  if has_function_privilege('anon','private.is_valid_iban(text)','EXECUTE')
     or has_function_privilege('authenticated','private.is_valid_iban(text)','EXECUTE')
     or has_function_privilege('service_role','private.is_valid_iban(text)','EXECUTE') then
    raise exception 'Private IBAN validator must not be executable by application roles';
  end if;

  if has_function_privilege('anon','public.submit_my_marketplace_payout_bank_details(text,text,text,text,text,text)','EXECUTE')
     or not has_function_privilege('authenticated','public.submit_my_marketplace_payout_bank_details(text,text,text,text,text,text)','EXECUTE') then
    raise exception 'Payout bank submission RPC grants are incorrect';
  end if;

  -- Supplier submits a valid IBAN. The raw value must be stored only in private schema.
  perform set_config('request.jwt.claim.sub',v_supplier::text,true);
  perform set_config('test.is_admin','false',true);
  v_raw_account := 'GB82WEST12345698765432';
  v_supplier_beneficiary := public.submit_my_marketplace_payout_bank_details(
    'Banco Sintético','Fornecedor Sintético','iban',v_raw_account,'DEUTDEFF','Agência de Teste'
  );

  if not exists (
    select 1 from public.marketplace_payout_beneficiaries b
    where b.id=v_supplier_beneficiary
      and b.user_id=v_supplier
      and b.channel='bank_transfer'
      and b.status='pending'
      and b.masked_account_label='IBAN •••• 5432'
      and b.provider_beneficiary_ref <> v_raw_account
  ) then
    raise exception 'Supplier bank submission did not create a masked pending beneficiary';
  end if;

  if not exists (
    select 1 from private.marketplace_payout_beneficiary_details d
    where d.beneficiary_id=v_supplier_beneficiary
      and d.account_identifier=v_raw_account
      and d.account_identifier_type='iban'
      and d.bank_name='Banco Sintético'
  ) then
    raise exception 'Supplier raw bank coordinates were not stored in the private table';
  end if;

  if not exists (
    select 1 from public.get_my_marketplace_payout_beneficiary_status() s
    where s.id=v_supplier_beneficiary
      and s.masked_account_label='IBAN •••• 5432'
      and s.status='pending'
  ) then
    raise exception 'Owner status RPC must return only the owner’s masked payout destination';
  end if;

  -- A malformed IBAN checksum must be rejected.
  begin
    perform public.submit_my_marketplace_payout_bank_details(
      'Banco Sintético','Fornecedor Sintético','iban','GB82WEST12345698765423',null,null
    );
    raise exception 'Malformed IBAN was unexpectedly accepted';
  exception when invalid_parameter_value then
    null;
  end;

  -- Drivers may submit a local NIB as their payout destination.
  perform set_config('request.jwt.claim.sub',v_driver::text,true);
  v_driver_beneficiary := public.submit_my_marketplace_payout_bank_details(
    'Banco do Motorista','Motorista Sintético','nib','123456789012345678901',null,'Balcão 02'
  );
  if not exists (
    select 1 from private.marketplace_payout_beneficiary_details d
    where d.beneficiary_id=v_driver_beneficiary
      and d.account_identifier='123456789012345678901'
      and d.account_identifier_type='nib'
  ) then
    raise exception 'Driver NIB was not persisted privately';
  end if;

  -- Buyers and other account types cannot register supplier/driver payout destinations.
  perform set_config('request.jwt.claim.sub',v_buyer::text,true);
  begin
    perform public.submit_my_marketplace_payout_bank_details(
      'Banco Sintético','Comprador Sintético','nib','123456789012345678901',null,null
    );
    raise exception 'Non-supplier/non-driver account unexpectedly submitted payout coordinates';
  exception when insufficient_privilege then
    null;
  end;

  -- A normal authenticated user cannot enumerate other users' raw payout details.
  perform set_config('request.jwt.claim.sub',v_buyer::text,true);
  perform set_config('test.is_admin','false',true);
  begin
    perform 1 from public.admin_list_marketplace_payout_beneficiaries('pending');
    raise exception 'Non-admin unexpectedly read raw payout bank details';
  exception when insufficient_privilege then
    null;
  end;

  -- Only finance admins can retrieve the raw account details for manual verification.
  perform set_config('request.jwt.claim.sub',v_unverified::text,true);
  perform set_config('test.is_admin','false',true);
  v_unverified_beneficiary := public.submit_my_marketplace_payout_bank_details(
    'Banco de Teste','Fornecedor Não Verificado','nib','109876543210987654321',null,null
  );

  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  perform set_config('test.is_admin','true',true);
  begin
    perform public.admin_review_marketplace_payout_beneficiary(v_unverified_beneficiary,'verified',null);
    raise exception 'Unverified profile unexpectedly received a verified payout destination';
  exception when check_violation then
    null;
  end;

  select count(*) into v_count
  from public.admin_list_marketplace_payout_beneficiaries('pending')
  where beneficiary_id=v_supplier_beneficiary
    and account_identifier=v_raw_account
    and bank_name='Banco Sintético'
    and profile_verified is true;
  if v_count <> 1 then
    raise exception 'Finance admin RPC did not return the private bank details for verification';
  end if;

  perform public.admin_review_marketplace_payout_beneficiary(v_supplier_beneficiary,'verified',null);
  if (select status from public.marketplace_payout_beneficiaries where id=v_supplier_beneficiary) <> 'verified' then
    raise exception 'Finance admin could not verify the submitted supplier bank destination';
  end if;

  if not exists (
    select 1 from public.marketplace_payout_audit
    where beneficiary_id=v_supplier_beneficiary
      and action='beneficiary.submitted_by_owner'
  ) or not exists (
    select 1 from public.marketplace_payout_audit
    where beneficiary_id=v_supplier_beneficiary
      and action='beneficiary.verified'
  ) then
    raise exception 'Payout bank submission and verification must both be audited';
  end if;

  -- A verified account cannot be silently replaced. After an admin disables it,
  -- the owner may submit a new pending destination while the old row is retained.
  perform set_config('request.jwt.claim.sub',v_supplier::text,true);
  perform set_config('test.is_admin','false',true);
  begin
    perform public.submit_my_marketplace_payout_bank_details(
      'Banco Sintético','Fornecedor Sintético','nib','123456789012345678901',null,null
    );
    raise exception 'Owner unexpectedly replaced a still-verified payout destination';
  exception when check_violation then
    null;
  end;

  perform set_config('request.jwt.claim.sub',v_admin::text,true);
  perform set_config('test.is_admin','true',true);
  begin
    perform public.admin_review_marketplace_payout_beneficiary(v_supplier_beneficiary,'disabled',null);
    raise exception 'Verified payout destination unexpectedly disabled without a reason';
  exception when invalid_parameter_value then
    null;
  end;

  perform public.admin_review_marketplace_payout_beneficiary(v_supplier_beneficiary,'disabled','Conta substituída');

  perform set_config('request.jwt.claim.sub',v_supplier::text,true);
  perform set_config('test.is_admin','false',true);
  v_supplier_replacement := public.submit_my_marketplace_payout_bank_details(
    'Banco Alternativo','Fornecedor Sintético','nib','987654321098765432109',null,'Agência Nova'
  );
  if not exists (
    select 1 from public.marketplace_payout_beneficiaries
    where id=v_supplier_replacement and status='pending'
  ) or (select status from public.marketplace_payout_beneficiaries where id=v_supplier_beneficiary) <> 'disabled' then
    raise exception 'A disabled payout destination must be retained while a replacement enters review';
  end if;

  raise notice 'PASS: supplier/driver bank destination submission, private storage, IBAN validation, admin-only review and audit';
end;
$test$;

rollback;
