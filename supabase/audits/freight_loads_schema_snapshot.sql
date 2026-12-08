-- Read-only schema inventory for public.freight_loads.
-- Run against an isolated database or a trusted project connection.
-- This script returns catalog metadata only; it does not read application rows
-- and performs no DDL or migration-ledger writes.

with target as (
  select 'public.freight_loads'::regclass as relation_oid
),
snapshot as (
  select jsonb_build_object(
    'relation', jsonb_build_object(
      'schema', n.nspname,
      'name', c.relname,
      'rls_enabled', c.relrowsecurity,
      'rls_forced', c.relforcerowsecurity
    ),
    'columns', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'position', a.attnum,
        'name', a.attname,
        'type', format_type(a.atttypid, a.atttypmod),
        'nullable', not a.attnotnull,
        'default', pg_get_expr(ad.adbin, ad.adrelid)
      ) order by a.attnum), '[]'::jsonb)
      from pg_attribute a
      left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
      where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    ),
    'constraints', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', con.conname,
        'type', con.contype,
        'definition', pg_get_constraintdef(con.oid, true)
      ) order by con.conname), '[]'::jsonb)
      from pg_constraint con where con.conrelid = c.oid
    ),
    'indexes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', i.indexrelid::regclass::text,
        'definition', pg_get_indexdef(i.indexrelid)
      ) order by i.indexrelid::regclass::text), '[]'::jsonb)
      from pg_index i where i.indrelid = c.oid
    ),
    'policies', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', p.policyname,
        'command', p.cmd,
        'roles', p.roles,
        'using', p.qual,
        'check', p.with_check
      ) order by p.policyname), '[]'::jsonb)
      from pg_policies p
      where p.schemaname = n.nspname and p.tablename = c.relname
    ),
    'triggers', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', t.tgname,
        'definition', pg_get_triggerdef(t.oid, true),
        'function', pn.nspname || '.' || p.proname,
        'function_definition', pg_get_functiondef(p.oid)
      ) order by t.tgname), '[]'::jsonb)
      from pg_trigger t
      join pg_proc p on p.oid = t.tgfoid
      join pg_namespace pn on pn.oid = p.pronamespace
      where t.tgrelid = c.oid and not t.tgisinternal
    )
  ) as schema_snapshot
  from target
  join pg_class c on c.oid = target.relation_oid
  join pg_namespace n on n.oid = c.relnamespace
)
select jsonb_pretty(schema_snapshot) as schema_snapshot
from snapshot;
