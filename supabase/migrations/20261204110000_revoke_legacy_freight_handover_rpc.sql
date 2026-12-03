-- The legacy handover RPC predates the paid-order and at-pickup gates.
-- Clients must use confirm_supplier_handover(uuid), which enforces both rules.
begin;

revoke all on function public.confirm_freight_handover(uuid) from public, anon, authenticated;

comment on function public.confirm_freight_handover(uuid) is
  'Legacy compatibility function. Client execution is revoked; use confirm_supplier_handover(uuid) for the current paid, at-pickup-gated handover workflow.';

commit;
