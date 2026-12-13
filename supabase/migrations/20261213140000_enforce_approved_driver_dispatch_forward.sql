-- Forward-only production repair for the remote driver dispatch gap.
-- Reapply the intended driver eligibility rules after the already-applied Dec 12 ledger.
do $$
begin
  if to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer)') is not null then
    execute 'revoke all on function public.submit_freight_quote(uuid,text,numeric,numeric,integer) from public, anon, authenticated, service_role';
    execute 'drop function public.submit_freight_quote(uuid,text,numeric,numeric,integer)';
  end if;
end;
$$;

create or replace function public.notify_verified_drivers_of_preorder_load()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.pre_order_id is null or new.status <> 'available' then
    return new;
  end if;

  insert into public.notifications (user_id, type, title, message, metadata)
  select distinct
    u.id,
    'freight_load',
    'Nova pré-compra para transporte',
    format(
      'O produto %s tem um pedido aceite de %s kg, de %s para %s. Abre Cargas para rever a rota e apresentar o teu preço.',
      new.product_name,
      to_char(new.weight_kg, 'FM999G999G999G990D00'),
      new.origin_label,
      new.destination_label
    ),
    jsonb_build_object(
      'pre_order_id', new.pre_order_id,
      'freight_load_id', new.id,
      'path', '/cargas'
    )
  from public.users as u
  where u.user_type::text = 'motorista'
    and u.email_verified is true
    and u.id <> new.created_by
    and exists (
      select 1
      from public.driver_licenses as dl
      where dl.driver_id = u.id
        and dl.verification_status = 'approved'
        and dl.issued_at <= current_date
        and dl.expires_at >= current_date
    )
    and exists (
      select 1
      from public.driver_vehicles as dv
      where dv.driver_id = u.id
        and dv.is_active is true
        and dv.verification_status = 'approved'
        and dv.capacity_kg >= new.weight_kg
        and dv.brakes_ok is true
        and dv.tires_ok is true
        and dv.lights_ok is true
        and dv.body_condition <> 'needs_attention'
        and dv.maintenance_valid_until >= current_date
        and dv.inspection_valid_until >= current_date
        and dv.insurance_valid_until >= current_date
    );

  return new;
end;
$function$;

revoke all on function public.notify_verified_drivers_of_preorder_load()
  from public, anon, authenticated, service_role;

create or replace function private.enforce_approved_driver_freight_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_assignment_changed boolean;
  v_user_type text;
  v_email_verified boolean;
  v_license public.driver_licenses%rowtype;
  v_vehicle public.driver_vehicles%rowtype;
begin
  if new.driver_id is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_assignment_changed := true;
  else
    v_assignment_changed := new.driver_id is distinct from old.driver_id
      or new.vehicle_id is distinct from old.vehicle_id
      or (new.status = 'accepted' and old.status is distinct from 'accepted');
  end if;

  if not v_assignment_changed then
    return new;
  end if;

  if new.driver_id = new.created_by then
    raise exception 'The freight creator cannot assign themselves as the delivery driver'
      using errcode = '42501';
  end if;

  if new.vehicle_id is null then
    raise exception 'A registered, approved vehicle is required for freight assignment'
      using errcode = '42501';
  end if;

  select u.user_type::text, u.email_verified
    into v_user_type, v_email_verified
  from public.users as u
  where u.id = new.driver_id
  for share;

  if v_user_type is distinct from 'motorista'
    or v_email_verified is distinct from true then
    raise exception 'Only an email-verified driver can be assigned to freight'
      using errcode = '42501';
  end if;

  select dl.* into v_license
  from public.driver_licenses as dl
  where dl.driver_id = new.driver_id
  for share;

  if not found
    or v_license.verification_status is distinct from 'approved'
    or v_license.issued_at > current_date
    or v_license.expires_at < current_date then
    raise exception 'A valid, administratively approved driving licence is required'
      using errcode = '42501';
  end if;

  select dv.* into v_vehicle
  from public.driver_vehicles as dv
  where dv.id = new.vehicle_id
    and dv.driver_id = new.driver_id
    and dv.is_active is true
  for share;

  if not found
    or v_vehicle.verification_status is distinct from 'approved' then
    raise exception 'The selected vehicle must be active and administratively approved'
      using errcode = '42501';
  end if;

  if new.weight_kg is null or new.weight_kg <= 0
    or v_vehicle.capacity_kg < new.weight_kg then
    raise exception 'The approved vehicle capacity is insufficient for this freight load'
      using errcode = '22023';
  end if;

  if v_vehicle.brakes_ok is distinct from true
    or v_vehicle.tires_ok is distinct from true
    or v_vehicle.lights_ok is distinct from true
    or v_vehicle.body_condition = 'needs_attention' then
    raise exception 'The selected vehicle does not meet minimum safety requirements'
      using errcode = '22023';
  end if;

  if v_vehicle.maintenance_valid_until is null
    or v_vehicle.maintenance_valid_until < current_date
    or v_vehicle.inspection_valid_until is null
    or v_vehicle.inspection_valid_until < current_date
    or v_vehicle.insurance_valid_until is null
    or v_vehicle.insurance_valid_until < current_date then
    raise exception 'Vehicle maintenance, inspection and insurance must be valid'
      using errcode = '22023';
  end if;

  return new;
end;
$function$;

revoke all on function private.enforce_approved_driver_freight_assignment()
  from public, anon, authenticated, service_role;

drop trigger if exists trg_enforce_approved_driver_freight_assignment
  on public.freight_loads;
drop trigger if exists trg_enforce_approved_driver_freight_assignment_update
  on public.freight_loads;

-- Keep INSERT and UPDATE as separate events so both paths are unambiguous.
create trigger trg_enforce_approved_driver_freight_assignment
  before insert
  on public.freight_loads
  for each row
  execute function private.enforce_approved_driver_freight_assignment();

create trigger trg_enforce_approved_driver_freight_assignment_update
  before update of driver_id, vehicle_id, status
  on public.freight_loads
  for each row
  execute function private.enforce_approved_driver_freight_assignment();

comment on function private.enforce_approved_driver_freight_assignment() is
  'Forward-only production guard: freight assignment requires an email-verified driver, approved current licence, and approved active safe vehicle with sufficient capacity and valid documents.';

comment on function public.notify_verified_drivers_of_preorder_load() is
  'Notifies only eligible drivers with an approved current licence and an approved active safe vehicle with sufficient capacity and valid documents.';
