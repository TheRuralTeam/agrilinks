-- Reconstruct the notifications table that exists in production but was
-- missing from the committed clean-replay chain.
-- This baseline is intentionally placed immediately before the first
-- historical migration that creates a policy on public.notifications.

begin;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  type text not null,
  title text not null,
  message text not null,
  read boolean not null default false,
  metadata jsonb,
  created_at timestamptz not null default now(),
  constraint notifications_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete cascade,
  constraint fk_notifications_user
    foreign key (user_id) references public.users(id) on delete cascade
);

create index if not exists idx_notifications_user_id
  on public.notifications(user_id);
create index if not exists idx_notifications_created_at
  on public.notifications(created_at desc);
create index if not exists idx_notifications_user_id_read
  on public.notifications(user_id, read);
create index if not exists idx_notifications_type
  on public.notifications(type);
create index if not exists idx_notifications_user_type_read
  on public.notifications(user_id, type, read);

alter table public.notifications enable row level security;

comment on table public.notifications is
  'User notification inbox. Base structure reconstructed from the production catalog for clean migration replay.';

commit;
