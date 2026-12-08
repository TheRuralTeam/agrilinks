-- Reconstruct the legacy payment_allocations table that exists in the
-- deployed project but was historically created outside the migration chain.
-- Keep this compatibility baseline before the marketplace allocation evolution.
-- On existing installations CREATE TABLE IF NOT EXISTS preserves the live table.

begin;

create table if not exists public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_intent_id uuid not null references public.payment_intents(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  recipient_user_id uuid references public.users(id) on delete restrict,
  allocation_type text not null
    check (allocation_type in ('seller','driver','agent','platform_fee','refund_reserve','other')),
  amount numeric not null check (amount > 0),
  currency char(3) not null default 'AOA' check (currency = upper(currency)),
  status text not null default 'pending'
    check (status in ('pending','blocked','available','paid','cancelled','refunded')),
  wallet_transaction_id uuid references public.transactions(id),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  released_at timestamptz,
  constraint payment_allocations_payment_intent_id_recipient_user_id_all_key
    unique (payment_intent_id, recipient_user_id, allocation_type)
);

create index if not exists idx_payment_allocations_payment
  on public.payment_allocations(payment_intent_id);

create index if not exists idx_payment_allocations_recipient
  on public.payment_allocations(recipient_user_id, status, created_at desc);

commit;
