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


-- Keep the final dispatch guard aligned with competing freight proposal approvals.
-- This forward migration runs after the proposal lifecycle migration and must not
-- replace its commercial approval checks with the older driver-only guard.
CREATE OR REPLACE FUNCTION private.enforce_approved_driver_freight_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_assignment_changed boolean;
  v_is_marketplace boolean;
  v_user_type text;
  v_email_verified boolean;
  v_license public.driver_licenses%ROWTYPE;
  v_vehicle public.driver_vehicles%ROWTYPE;
  v_payment_status text;
  v_has_approved_proposal boolean;
BEGIN
  v_is_marketplace := NEW.pre_order_id IS NOT NULL;

  IF TG_OP = 'UPDATE' AND NEW.pre_order_id IS DISTINCT FROM OLD.pre_order_id
    AND (OLD.pre_order_id IS NOT NULL OR NEW.driver_id IS NOT NULL) THEN
    RAISE EXCEPTION 'A marketplace order link cannot be changed after it is established or after driver assignment'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.pre_order_id IS NOT NULL THEN
    v_is_marketplace := true;
  END IF;

  -- Reopening an unpaid marketplace load closes the previous assignment and
  -- clears stale approvals before another driver can submit a new proposal.
  IF TG_OP = 'UPDATE' AND OLD.driver_id IS NOT NULL AND NEW.driver_id IS NULL
    AND OLD.pre_order_id IS NOT NULL THEN
    IF NEW.status NOT IN ('available', 'open', 'agendado') THEN
      RAISE EXCEPTION 'A marketplace load can only be reopened before dispatch'
        USING ERRCODE = '42501';
    END IF;

    SELECT po.payment_status INTO v_payment_status
    FROM public.pre_orders AS po
    WHERE po.id = OLD.pre_order_id
    FOR SHARE;

    IF coalesce(v_payment_status, 'unpaid') <> 'unpaid' THEN
      RAISE EXCEPTION 'A marketplace load cannot be reassigned after payment has started'
        USING ERRCODE = '42501';
    END IF;

    WITH closed_assignments AS (
      UPDATE public.freight_load_proposals AS proposal
      SET status = 'superseded', updated_at = now()
      WHERE proposal.freight_load_id = OLD.id
        AND proposal.status IN ('approved', 'legacy_assigned')
      RETURNING proposal.id, proposal.freight_load_id, proposal.revision
    )
    INSERT INTO public.freight_load_proposal_events (
      proposal_id, freight_load_id, actor_id, event_type, revision, metadata
    )
    SELECT closed_assignments.id, closed_assignments.freight_load_id,
      coalesce(auth.uid(), OLD.driver_id), 'superseded', closed_assignments.revision,
      jsonb_build_object('reason', 'marketplace_load_reopened_after_driver_unassignment')
    FROM closed_assignments;

    NEW.vehicle_id := NULL;
    NEW.driver_quote_status := 'not_offered';
    NEW.buyer_quote_approved := false;
    NEW.supplier_quote_approved := false;
    NEW.driver_offered_price := NULL;
    NEW.driver_price_method := NULL;
    NEW.route_distance_km := NULL;
    NEW.route_duration_minutes := NULL;
    NEW.accepted_at := NULL;
    NEW.driver_commitment_confirmed_at := NULL;
  END IF;

  -- Unassignment has now been fully normalized. Rows without a driver must
  -- return before the assignment-only validation below, not before cleanup.
  IF NEW.driver_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_assignment_changed := TG_OP = 'INSERT'
    OR NEW.pre_order_id IS DISTINCT FROM OLD.pre_order_id
    OR NEW.driver_id IS DISTINCT FROM OLD.driver_id
    OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
    OR (NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'accepted')
    OR NEW.driver_quote_status IS DISTINCT FROM OLD.driver_quote_status
    OR NEW.buyer_quote_approved IS DISTINCT FROM OLD.buyer_quote_approved
    OR NEW.supplier_quote_approved IS DISTINCT FROM OLD.supplier_quote_approved
    OR NEW.driver_offered_price IS DISTINCT FROM OLD.driver_offered_price;

  IF NOT v_assignment_changed THEN
    RETURN NEW;
  END IF;

  IF NEW.created_by = NEW.driver_id THEN
    RAISE EXCEPTION 'The freight creator cannot assign themselves as the delivery driver'
      USING ERRCODE = '42501';
  END IF;

  -- Do not permit marketplace assignment until the proposal lifecycle is installed.
  -- This keeps older production schemas fail-closed during the staged migration rollout.
  IF v_is_marketplace
    AND (to_regclass('public.freight_load_proposals') IS NULL
      OR to_regclass('public.freight_load_proposal_events') IS NULL) THEN
    RAISE EXCEPTION 'Marketplace proposal approval workflow is not installed; assignment is blocked'
      USING ERRCODE = '55000';
  END IF;

  IF v_is_marketplace AND (
    NEW.driver_quote_status IS DISTINCT FROM 'approved'
    OR NEW.buyer_quote_approved IS DISTINCT FROM TRUE
    OR NEW.supplier_quote_approved IS DISTINCT FROM TRUE
    OR NEW.driver_offered_price IS NULL
    OR NEW.driver_offered_price <= 0
  ) THEN
    RAISE EXCEPTION 'Marketplace freight may only be assigned after buyer selection, supplier approval and a valid agreed freight price'
      USING ERRCODE = '42501';
  END IF;

  IF v_is_marketplace THEN
    -- Dynamic SQL avoids resolving the proposal relation before the explicit
    -- fail-closed schema check above has run on older production deployments.
    EXECUTE $proposal_check$
      SELECT EXISTS (
        SELECT 1 FROM public.freight_load_proposals AS approved_proposal
        WHERE approved_proposal.freight_load_id = $1
          AND approved_proposal.driver_id = $2
          AND approved_proposal.vehicle_id = $3
          AND approved_proposal.status = 'approved'
          AND approved_proposal.selected_at IS NOT NULL
          AND approved_proposal.supplier_responded_at IS NOT NULL
      )
    $proposal_check$
    INTO v_has_approved_proposal
    USING NEW.id, NEW.driver_id, NEW.vehicle_id;

    IF NOT v_has_approved_proposal THEN
      RAISE EXCEPTION 'Marketplace freight may only be assigned after buyer selection, supplier approval and a valid agreed freight price'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.vehicle_id IS NULL THEN
    RAISE EXCEPTION 'A registered, approved vehicle is required for freight assignment'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.user_type::text, u.email_verified
    INTO v_user_type, v_email_verified
  FROM public.users AS u
  WHERE u.id = NEW.driver_id
  FOR SHARE;

  IF v_user_type IS DISTINCT FROM 'motorista'
    OR v_email_verified IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Only an email-verified driver can be assigned to freight'
      USING ERRCODE = '42501';
  END IF;

  SELECT dl.* INTO v_license
  FROM public.driver_licenses AS dl
  WHERE dl.driver_id = NEW.driver_id
  FOR SHARE;

  IF NOT FOUND
    OR v_license.verification_status IS DISTINCT FROM 'approved'
    OR v_license.issued_at > current_date
    OR v_license.expires_at < current_date THEN
    RAISE EXCEPTION 'A valid, administratively approved driving licence is required'
      USING ERRCODE = '42501';
  END IF;

  SELECT dv.* INTO v_vehicle
  FROM public.driver_vehicles AS dv
  WHERE dv.id = NEW.vehicle_id
    AND dv.driver_id = NEW.driver_id
    AND dv.is_active IS TRUE
  FOR SHARE;

  IF NOT FOUND
    OR v_vehicle.verification_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'The selected vehicle must be active and administratively approved'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.weight_kg IS NULL OR NEW.weight_kg <= 0
    OR v_vehicle.capacity_kg < NEW.weight_kg THEN
    RAISE EXCEPTION 'The approved vehicle capacity is insufficient for this freight load'
      USING ERRCODE = '22023';
  END IF;

  IF v_vehicle.brakes_ok IS DISTINCT FROM TRUE
    OR v_vehicle.tires_ok IS DISTINCT FROM TRUE
    OR v_vehicle.lights_ok IS DISTINCT FROM TRUE
    OR v_vehicle.body_condition = 'needs_attention' THEN
    RAISE EXCEPTION 'The selected vehicle does not meet minimum safety requirements'
      USING ERRCODE = '22023';
  END IF;

  IF v_vehicle.maintenance_valid_until IS NULL
    OR v_vehicle.maintenance_valid_until < current_date
    OR v_vehicle.inspection_valid_until IS NULL
    OR v_vehicle.inspection_valid_until < current_date
    OR v_vehicle.insurance_valid_until IS NULL
    OR v_vehicle.insurance_valid_until < current_date THEN
    RAISE EXCEPTION 'Vehicle maintenance, inspection and insurance must be valid'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;
