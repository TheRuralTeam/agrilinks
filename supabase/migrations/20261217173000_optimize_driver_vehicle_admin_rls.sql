-- Avoid expensive nested admin-role helpers in the driver-vehicle RLS path.
-- Use one bounded SECURITY DEFINER lookup and avoid an ALL policy that duplicates SELECT evaluation.
begin;

create or replace function private.can_manage_driver_compliance()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null
    and (
      coalesce(auth.jwt() #>> '{app_metadata,role}' = 'admin', false)
      or coalesce(auth.jwt() #>> '{app_metadata,is_admin}' = 'true', false)
      or lower(coalesce(auth.jwt() ->> 'email', '')) = 'suporteagrilink@gmail.com'
      or exists (
        select 1
        from public.admin_permissions ap
        where ap.user_id = auth.uid()
          and ap.permission = 'manage_users'::public.admin_permission
      )
      or exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and (
            u.is_super_root is true
            or (
              u.is_root_admin is true
              and exists (
                select 1
                from public.user_roles ur
                where ur.user_id = u.id
                  and ur.role = 'admin'::public.app_role
              )
            )
          )
      )
    );
$function$;

revoke all on function private.can_manage_driver_compliance() from public, anon;
grant execute on function private.can_manage_driver_compliance() to authenticated;

drop policy if exists "Admins can manage driver vehicles" on public.driver_vehicles;
drop policy if exists "Drivers can view own vehicles" on public.driver_vehicles;
drop policy if exists "Admins can insert driver vehicles" on public.driver_vehicles;
drop policy if exists "Admins can update driver vehicles" on public.driver_vehicles;
drop policy if exists "Admins can delete driver vehicles" on public.driver_vehicles;

create policy "Drivers and admins can view driver vehicles"
  on public.driver_vehicles
  for select
  to authenticated
  using (
    driver_id = (select auth.uid())
    or private.can_manage_driver_compliance()
  );

create policy "Admins can insert driver vehicles"
  on public.driver_vehicles
  for insert
  to authenticated
  with check (private.can_manage_driver_compliance());

create policy "Admins can update driver vehicles"
  on public.driver_vehicles
  for update
  to authenticated
  using (private.can_manage_driver_compliance())
  with check (private.can_manage_driver_compliance());

create policy "Admins can delete driver vehicles"
  on public.driver_vehicles
  for delete
  to authenticated
  using (private.can_manage_driver_compliance());

commit;
