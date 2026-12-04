-- Preserve the legacy RPC name for older mobile clients, but route it
-- through the current paid-order and at-pickup authorization gate.
begin;

create or replace function public.confirm_freight_handover(p_freight_load_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform public.confirm_supplier_handover(p_freight_load_id);
end;
$function$;

revoke all on function public.confirm_freight_handover(uuid) from public, anon, authenticated;
grant execute on function public.confirm_freight_handover(uuid) to authenticated;

comment on function public.confirm_freight_handover(uuid) is
  'Backward-compatible alias. Delegates to confirm_supplier_handover(uuid), preserving the paid-order and at-pickup gates.';

commit;
