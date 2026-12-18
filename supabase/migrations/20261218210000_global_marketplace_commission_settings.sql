begin;

create table if not exists public.marketplace_commission_settings (
  singleton boolean primary key default true check (singleton is true),
  supplier_commission_rate numeric(4,2) not null default 10.00
    check (supplier_commission_rate = 10.00),
  freight_commission_rate numeric(4,2) not null default 8.00
    check (freight_commission_rate between 8.00 and 10.00),
  updated_by uuid references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now()
);

alter table public.marketplace_commission_settings enable row level security;
revoke all on public.marketplace_commission_settings from public, anon, authenticated;

insert into public.marketplace_commission_settings (
  singleton, supplier_commission_rate, freight_commission_rate
) values (true, 10.00, 8.00)
on conflict (singleton) do nothing;

create or replace function public.admin_get_marketplace_commission_settings()
returns table (
  supplier_commission_rate numeric,
  freight_commission_rate numeric,
  updated_at timestamptz,
  updated_by uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  perform public.assert_payment_admin();
  return query
  select s.supplier_commission_rate, s.freight_commission_rate, s.updated_at, s.updated_by
  from public.marketplace_commission_settings s
  where s.singleton is true;
end;
$function$;

create or replace function public.admin_set_marketplace_commission_rate(p_freight_rate numeric)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_previous_rate numeric(4,2);
begin
  perform public.assert_payment_admin();
  if p_freight_rate is null
     or p_freight_rate < 8.00 or p_freight_rate > 10.00
     or round(p_freight_rate, 2) <> p_freight_rate then
    raise exception 'FREIGHT_COMMISSION_RATE_MUST_BE_8_TO_10' using errcode = '22023';
  end if;

  select freight_commission_rate into v_previous_rate
  from public.marketplace_commission_settings
  where singleton is true
  for update;

  update public.marketplace_commission_settings
  set freight_commission_rate = p_freight_rate,
      updated_by = auth.uid(),
      updated_at = now()
  where singleton is true;

  if not found then
    raise exception 'MARKETPLACE_COMMISSION_SETTINGS_MISSING' using errcode = '55000';
  end if;

  insert into public.audit_logs(user_id, action, event_type, details)
  values (
    auth.uid(),
    'marketplace_commission_settings.updated',
    'MARKETPLACE_COMMISSION_SETTINGS_UPDATED',
    jsonb_build_object(
      'supplier_commission_rate', 10.00,
      'freight_commission_rate', p_freight_rate,
      'previous_freight_commission_rate', v_previous_rate
    )
  );
  return true;
end;
$function$;

-- Keep the old RPC signature safe for already-open clients, but route it to the global setting.
create or replace function public.admin_set_marketplace_freight_commission_rate(
  p_pre_order_id uuid,
  p_rate numeric
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform public.assert_payment_admin();
  return public.admin_set_marketplace_commission_rate(p_rate);
end;
$function$;

-- The checkout reads the global policy; it no longer requires a per-order terms row.
do $migration$
declare
  v_definition text;
  v_original text;
begin
  v_definition := pg_get_functiondef('public.get_marketplace_checkout_summary(uuid)'::regprocedure);
  v_original := v_definition;
  v_definition := regexp_replace(
    v_definition,
    'if not exists \([[:space:]]*select 1 from public\.marketplace_payment_terms terms[[:space:]]*where terms\.pre_order_id = v_order\.id[[:space:]]*and terms\.supplier_commission_rate = 10\.00[[:space:]]*and terms\.freight_commission_rate between 8\.00 and 10\.00[[:space:]]*\) then',
    'if not exists (select 1 from public.marketplace_commission_settings where singleton is true) then',
    'i'
  );
  if v_definition = v_original then
    raise exception 'CHECKOUT_SUMMARY_GLOBAL_COMMISSION_REWRITE_FAILED';
  end if;
  execute v_definition;

  v_definition := pg_get_functiondef('public.get_marketplace_payment_recipients(uuid)'::regprocedure);
  v_original := v_definition;
  v_definition := regexp_replace(
    v_definition,
    '[[:space:]]*or not exists \([[:space:]]*select 1 from public\.marketplace_payment_terms t where t\.pre_order_id=v_order\.id[[:space:]]*\)',
    '',
    'i'
  );
  if v_definition = v_original then
    raise exception 'PAYMENT_RECIPIENTS_GLOBAL_COMMISSION_REWRITE_FAILED';
  end if;
  execute v_definition;

  v_definition := pg_get_functiondef('public.create_authorized_recipient_payment_intent(uuid,uuid,uuid)'::regprocedure);
  v_original := v_definition;
  v_definition := replace(
    v_definition,
    'v_terms public.marketplace_payment_terms%rowtype;',
    'v_supplier_commission_rate numeric(4,2);' || chr(10) || '  v_freight_commission_rate numeric(4,2);'
  );
  v_definition := regexp_replace(
    v_definition,
    'select \* into v_terms[[:space:]]*from public\.marketplace_payment_terms as mt[[:space:]]*where mt\.pre_order_id = p_pre_order_id[[:space:]]*for share;[[:space:]]*if not found then raise exception ''FINANCIAL_TERMS_REQUIRED'' using errcode = ''22023''; end if;',
    'select supplier_commission_rate, freight_commission_rate into v_supplier_commission_rate, v_freight_commission_rate from public.marketplace_commission_settings where singleton is true for share; if not found then raise exception ''FINANCIAL_TERMS_REQUIRED'' using errcode = ''22023''; end if;',
    'i'
  );
  v_definition := replace(v_definition, 'v_terms.supplier_commission_rate', 'v_supplier_commission_rate');
  v_definition := replace(v_definition, 'v_terms.freight_commission_rate', 'v_freight_commission_rate');
  if v_definition = v_original or position('v_terms' in v_definition) > 0 then
    raise exception 'PAYMENT_INTENT_GLOBAL_COMMISSION_REWRITE_FAILED';
  end if;
  execute v_definition;
end;
$migration$;

revoke all on function public.admin_get_marketplace_commission_settings() from public, anon;
revoke all on function public.admin_set_marketplace_commission_rate(numeric) from public, anon;
revoke all on function public.admin_set_marketplace_freight_commission_rate(uuid, numeric) from public, anon;
grant execute on function public.admin_get_marketplace_commission_settings() to authenticated;
grant execute on function public.admin_set_marketplace_commission_rate(numeric) to authenticated;
grant execute on function public.admin_set_marketplace_freight_commission_rate(uuid, numeric) to authenticated;

commit;