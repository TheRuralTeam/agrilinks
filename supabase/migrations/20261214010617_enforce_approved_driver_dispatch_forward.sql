-- Forward-only production repair for the remote driver dispatch gap.
-- Reapply the intended driver eligibility rules after the already-applied Dec 12 ledger.

-- The forward repair must not depend on a prior migration having created this schema.
create schema if not exists private;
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
declare
  v_driver_id uuid;
begin
  if new.pre_order_id is null or new.status <> 'available' then
    return new;
  end if;

  for v_driver_id in
    select u.id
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
      )
  loop
    -- Share the same per-driver lock as the backfill notification path so
    -- load creation and eligibility approval cannot race into duplicates.
    perform pg_advisory_xact_lock(
      hashtextextended('driver-load-notifications:' || v_driver_id::text, 0)
    );

    if not exists (
      select 1
      from public.notifications n
      where n.user_id = v_driver_id
        and n.type = 'freight_load'
        and n.metadata->>'freight_load_id' = new.id::text
    ) then
      insert into public.notifications (user_id, type, title, message, metadata)
      values (
        v_driver_id,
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
      );
    end if;
  end loop;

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


-- When a driver's licence or vehicle becomes eligible after a load already exists,
-- notify that driver about still-available loads. Serialize per driver and avoid
-- duplicate notifications for the same load.
create or replace function public.notify_available_freight_loads_to_eligible_driver()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_driver_id uuid := new.driver_id;
begin
  if v_driver_id is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('driver-load-notifications:' || v_driver_id::text, 0)
  );

  if not exists (
    select 1
    from public.users u
    where u.id = v_driver_id
      and u.user_type::text = 'motorista'
      and u.email_verified is true
  ) or not exists (
    select 1
    from public.driver_licenses dl
    where dl.driver_id = v_driver_id
      and dl.verification_status = 'approved'
      and dl.issued_at <= current_date
      and dl.expires_at >= current_date
  ) or not exists (
    select 1
    from public.driver_vehicles dv
    where dv.driver_id = v_driver_id
      and dv.is_active is true
      and dv.verification_status = 'approved'
      and dv.brakes_ok is true
      and dv.tires_ok is true
      and dv.lights_ok is true
      and dv.body_condition <> 'needs_attention'
      and dv.maintenance_valid_until >= current_date
      and dv.inspection_valid_until >= current_date
      and dv.insurance_valid_until >= current_date
  ) then
    return new;
  end if;

  insert into public.notifications (user_id, type, title, message, metadata)
  select
    v_driver_id,
    'freight_load',
    'Carga disponível para transporte',
    format(
      'O produto %s tem uma carga disponível de %s kg, de %s para %s. Abre Cargas para rever a rota e apresentar o teu preço.',
      fl.product_name,
      to_char(fl.weight_kg, 'FM999G999G999G990D00'),
      fl.origin_label,
      fl.destination_label
    ),
    jsonb_build_object(
      'pre_order_id', fl.pre_order_id,
      'freight_load_id', fl.id,
      'path', '/cargas'
    )
  from public.freight_loads fl
  where fl.pre_order_id is not null
    and fl.status = 'available'
    and fl.driver_id is null
    and fl.created_by <> v_driver_id
    and exists (
      select 1
      from public.driver_vehicles dv
      where dv.driver_id = v_driver_id
        and dv.is_active is true
        and dv.verification_status = 'approved'
        and dv.capacity_kg >= fl.weight_kg
        and dv.brakes_ok is true
        and dv.tires_ok is true
        and dv.lights_ok is true
        and dv.body_condition <> 'needs_attention'
        and dv.maintenance_valid_until >= current_date
        and dv.inspection_valid_until >= current_date
        and dv.insurance_valid_until >= current_date
    )
    and not exists (
      select 1
      from public.notifications n
      where n.user_id = v_driver_id
        and n.type = 'freight_load'
        and n.metadata->>'freight_load_id' = fl.id::text
    );

  return new;
end;
$function$;

revoke all on function public.notify_available_freight_loads_to_eligible_driver()
  from public, anon, authenticated, service_role;

drop trigger if exists trg_notify_available_loads_after_driver_license_review
  on public.driver_licenses;
create trigger trg_notify_available_loads_after_driver_license_review
after insert or update of driver_id, verification_status, issued_at, expires_at
on public.driver_licenses
for each row
execute function public.notify_available_freight_loads_to_eligible_driver();

drop trigger if exists trg_notify_available_loads_after_driver_vehicle_review
  on public.driver_vehicles;
create trigger trg_notify_available_loads_after_driver_vehicle_review
after insert or update of driver_id, is_active, verification_status, capacity_kg,
  brakes_ok, tires_ok, lights_ok, body_condition, maintenance_valid_until,
  inspection_valid_until, insurance_valid_until
on public.driver_vehicles
for each row
execute function public.notify_available_freight_loads_to_eligible_driver();

comment on function public.notify_available_freight_loads_to_eligible_driver() is
  'Notifies a newly eligible driver about existing unassigned available loads after licence or vehicle review, with per-driver serialization and duplicate suppression.';

-- Refresh PostgREST after removing the legacy RPC overload.
notify pgrst, 'reload schema';
