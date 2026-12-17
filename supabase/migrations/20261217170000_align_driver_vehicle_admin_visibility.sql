-- Keep driver vehicle visibility aligned with the admin route, including super-root accounts.
-- Drivers retain access only to their own records; compliance administrators can review all vehicles.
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
      public.has_admin_permission(auth.uid(), 'manage_users'::public.admin_permission)
      or public.is_root_admin(auth.uid())
      or public.is_agrilink_admin()
      or exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_super_root is true
      )
    );
$function$;

revoke all on function private.can_manage_driver_compliance() from public, anon;
grant execute on function private.can_manage_driver_compliance() to authenticated;

drop policy if exists "Admins can manage driver vehicles" on public.driver_vehicles;
create policy "Admins can manage driver vehicles"
  on public.driver_vehicles
  for all
  to authenticated
  using (private.can_manage_driver_compliance())
  with check (private.can_manage_driver_compliance());

drop policy if exists "Drivers can view own vehicles" on public.driver_vehicles;
create policy "Drivers can view own vehicles"
  on public.driver_vehicles
  for select
  to authenticated
  using (
    driver_id = (select auth.uid())
    or private.can_manage_driver_compliance()
  );

commit;
