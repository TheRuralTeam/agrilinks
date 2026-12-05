-- Sourcing writes are routed through audited SECURITY DEFINER RPCs.
-- Match the production privilege contract: authenticated users may read the
-- sourcing catalogue and create requests, but cannot mutate leads, quotes,
-- quote events or purchases directly.
REVOKE ALL ON TABLE public.sourcing_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.sourcing_requests TO authenticated;

REVOKE ALL ON TABLE public.sourcing_supplier_leads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sourcing_supplier_leads TO authenticated;

REVOKE ALL ON TABLE public.sourcing_supplier_quotes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sourcing_supplier_quotes TO authenticated;

REVOKE ALL ON TABLE public.sourcing_quote_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sourcing_quote_events TO authenticated;

REVOKE ALL ON TABLE public.sourcing_purchases FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sourcing_purchases TO authenticated;
