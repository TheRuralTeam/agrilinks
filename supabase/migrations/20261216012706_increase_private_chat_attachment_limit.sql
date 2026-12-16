-- Increase the private E2EE chat attachment limit without changing access policy.
-- The client caps plaintext at 10 MiB; AES-GCM adds a 16-byte authentication tag.
begin;

insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 10485776)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

do $$
declare
  v_limit bigint;
  v_private boolean;
begin
  select file_size_limit, not public
    into v_limit, v_private
  from storage.buckets
  where id = 'chat-files';

  if v_limit is null or v_limit < 10485776 or v_private is distinct from true then
    raise exception 'Private chat bucket limit or visibility is incorrect';
  end if;
end;
$$;

commit;
