-- Restore the remote payment_refunds contract to the versioned schema.
-- The live catalog had this empty table, but no repository migration created it.
-- Keep refund writes server-controlled; authenticated clients receive SELECT only.

create table if not exists public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_intent_id uuid not null
    references public.payment_intents(id) on delete restrict,
  order_id uuid
    references public.orders(id) on delete restrict,
  provider_id text not null
    references public.payment_providers(id),
  idempotency_key uuid not null default gen_random_uuid(),
  provider_reference text,
  amount numeric not null,
  currency character(3) not null default 'AOA',
  reason text,
  status text not null default 'created'
    check (status in ('created', 'pending', 'processing', 'succeeded', 'failed', 'cancelled')),
  failure_code text,
  failure_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint payment_refunds_amount_check check (amount > 0),
  constraint payment_refunds_currency_check check (currency = upper(currency)),
  constraint payment_refunds_idempotency_key_key unique (idempotency_key),
  constraint payment_refunds_provider_id_provider_reference_key unique (provider_id, provider_reference)
);

create index if not exists idx_payment_refunds_intent
  on public.payment_refunds (payment_intent_id, created_at desc);

alter table public.payment_refunds enable row level security;

drop policy if exists payment_refunds_select_own on public.payment_refunds;
create policy payment_refunds_select_own
on public.payment_refunds
for select
to authenticated
using (
  exists (
    select 1
    from public.payment_intents pi
    where pi.id = payment_refunds.payment_intent_id
      and pi.user_id = auth.uid()
  )
);

revoke all on table public.payment_refunds from public, anon, authenticated;
grant select on table public.payment_refunds to authenticated;
grant all on table public.payment_refunds to service_role;

notify pgrst, 'reload schema';
