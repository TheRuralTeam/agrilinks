do $roles$
begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end
$roles$;
create schema if not exists vault;
create table vault.decrypted_secrets(name text primary key,decrypted_secret text not null);
insert into vault.decrypted_secrets(name,decrypted_secret)
values('chat_cleanup_cron_secret','ci-secret-not-production');

create table public.chat_attachment_deletion_queue(
 id uuid primary key default gen_random_uuid(),
 bucket_id text not null,
 object_paths text[] not null default '{}',
 status text not null default 'pending',
 attempts integer not null default 0,
 locked_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 completed_at timestamptz,
 last_error text
);
