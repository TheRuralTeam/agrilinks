-- Restrict administrator-only product policies to authenticated sessions.
-- The public active-product policy remains available to anon and authenticated.
-- Do not grant anon EXECUTE on has_role(): that would expose an admin role oracle.

drop policy if exists "Admins podem ver todos os produtos" on public.products;
create policy "Admins podem ver todos os produtos"
on public.products
for select
to authenticated
using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "Admins podem deletar todos os produtos" on public.products;
create policy "Admins podem deletar todos os produtos"
on public.products
for delete
to authenticated
using (public.has_role(auth.uid(), 'admin'::public.app_role));

do $$
begin
  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'products'
      and policyname in ('Admins podem ver todos os produtos', 'Admins podem deletar todos os produtos')
      and 'anon' = any(roles)
  ) then
    raise exception 'Product administrator policies must not target anon';
  end if;
end;
$$;
