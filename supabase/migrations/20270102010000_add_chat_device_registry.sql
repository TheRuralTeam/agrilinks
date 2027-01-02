-- Multi-device E2EE foundation.
-- Public device keys only; private CryptoKeys must remain on user devices.
create table if not exists public.chat_devices (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  public_key jsonb not null,
  key_version smallint not null default 2 check (key_version = 2),
  device_label text,
  key_fingerprint text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint chat_devices_public_key_shape check (
    jsonb_typeof(public_key) = 'object'
    and public_key ->> 'kty' = 'EC'
    and public_key ->> 'crv' = 'P-256'
    and coalesce(public_key ->> 'x', '') <> ''
    and coalesce(public_key ->> 'y', '') <> ''
    and public_key ? 'x'
    and public_key ? 'y'
    and not (public_key ? 'd')
  ),
  constraint chat_devices_fingerprint_length check (
    length(key_fingerprint) between 32 and 128
  ),
  constraint chat_devices_label_length check (
    device_label is null or length(device_label) <= 80
  )
);

create unique index if not exists chat_devices_user_fingerprint_uidx
  on public.chat_devices(user_id, key_fingerprint);
create index if not exists chat_devices_active_user_idx
  on public.chat_devices(user_id, last_seen_at desc)
  where revoked_at is null;

alter table public.chat_devices enable row level security;

drop policy if exists "Chat device public keys visible to conversation participants"
  on public.chat_devices;
create policy "Chat device public keys visible to conversation participants"
  on public.chat_devices
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1
      from public.conversations c
      where auth.uid() in (c.user_id, c.participant_id, c.peer_user_id)
        and chat_devices.user_id in (c.user_id, c.participant_id, c.peer_user_id)
    )
  );

drop policy if exists "Users register their own chat devices"
  on public.chat_devices;
create policy "Users register their own chat devices"
  on public.chat_devices
  for insert to authenticated
  with check (user_id = auth.uid() and revoked_at is null);

drop policy if exists "Users update their own chat devices"
  on public.chat_devices;
create policy "Users update their own chat devices"
  on public.chat_devices
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users revoke their own chat devices"
  on public.chat_devices;
create policy "Users revoke their own chat devices"
  on public.chat_devices
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.chat_devices from anon, public;
grant select, insert, update, delete on public.chat_devices to authenticated;

comment on table public.chat_devices is
  'Public ECDH device keys for client-side multi-device E2EE. Private keys must never be stored here.';
comment on column public.chat_devices.key_fingerprint is
  'Client-computed SHA-256 fingerprint of the canonical public JWK; used for pairing verification.';
