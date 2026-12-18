-- Public legal-document RPC reads only rows already exposed by the table's
-- anon/authenticated SELECT grant and published-only RLS policy.
-- SECURITY INVOKER makes that existing policy apply instead of bypassing it.
ALTER FUNCTION public.get_current_legal_documents() SECURITY INVOKER;
