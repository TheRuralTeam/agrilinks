\set ON_ERROR_STOP on
do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'create role anon nologin';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'create role authenticated nologin';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'create role service_role nologin';
  end if;
end;
$roles$;

create schema auth;
create table auth.users (id uuid primary key);
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create schema realtime;
create table realtime.messages (id integer primary key, payload text);
alter table realtime.messages enable row level security;
create or replace function realtime.topic()
returns text language sql stable
as $$ select current_setting('realtime.topic', true) $$;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint
);
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', true, 36700160);

create table public.conversations (
  id uuid primary key,
  user_id uuid not null,
  participant_id uuid,
  peer_user_id uuid
);
create table public.messages (
  id uuid primary key,
  conversation_id uuid references public.conversations(id),
  sender_id uuid,
  receiver_id uuid
);

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003');
insert into public.conversations (id, user_id, participant_id)
values ('10000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000002');
insert into realtime.messages (id, payload) values (1, 'presence');

grant usage on schema auth, realtime to authenticated;
grant execute on function auth.uid() to authenticated;
grant execute on function realtime.topic() to authenticated;
grant select on realtime.messages, public.conversations, public.messages to authenticated;
