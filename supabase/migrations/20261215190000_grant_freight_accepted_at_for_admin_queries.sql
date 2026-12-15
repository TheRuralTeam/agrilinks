-- Restore the accepted_at field used by the authenticated freight operations dashboard.
-- freight_loads is intentionally column-granted; this timestamp is safe to expose
-- under the existing row-level policies and is required by AdminFreightOperations.
begin;
grant select (accepted_at) on public.freight_loads to authenticated;
commit;
