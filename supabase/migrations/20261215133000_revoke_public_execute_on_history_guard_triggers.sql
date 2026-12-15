-- Trigger guard functions are invoked by PostgreSQL triggers, not by client RPCs.
-- Remove default PUBLIC/anon/authenticated EXECUTE while retaining service-role maintenance access.
begin;
revoke all on function public.prevent_freight_load_delete_with_history() from public, anon, authenticated;
revoke all on function public.prevent_order_delete_with_history() from public, anon, authenticated;
revoke all on function public.prevent_pre_order_delete_with_history() from public, anon, authenticated;
revoke all on function public.prevent_product_delete_with_marketplace_history() from public, anon, authenticated;
revoke all on function public.prevent_user_delete_with_retained_history() from public, anon, authenticated;
grant execute on function public.prevent_freight_load_delete_with_history() to service_role;
grant execute on function public.prevent_order_delete_with_history() to service_role;
grant execute on function public.prevent_pre_order_delete_with_history() to service_role;
grant execute on function public.prevent_product_delete_with_marketplace_history() to service_role;
grant execute on function public.prevent_user_delete_with_retained_history() to service_role;
commit;
