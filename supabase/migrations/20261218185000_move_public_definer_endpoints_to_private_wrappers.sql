BEGIN;

-- These four public endpoints have no catalog or textual callers, and their
-- implementations already use explicit public-schema references and empty search_path.
-- Keep the RPC signatures stable while placing privileged bodies in non-exposed private schema.
ALTER FUNCTION public.record_agrilink_ad_event(uuid,text,uuid) SET SCHEMA private;
ALTER FUNCTION public.record_product_share_event(uuid,text,uuid,uuid) SET SCHEMA private;
ALTER FUNCTION public.submit_public_contact(text,text,text,text) SET SCHEMA private;
ALTER FUNCTION public.validate_agent_code(text) SET SCHEMA private;

GRANT USAGE ON SCHEMA private TO anon;

CREATE OR REPLACE FUNCTION public.record_agrilink_ad_event(
  p_ad_id uuid,
  p_event_type text,
  p_visitor_token uuid DEFAULT NULL::uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.record_agrilink_ad_event($1, $2, $3);
$function$;

CREATE OR REPLACE FUNCTION public.record_product_share_event(
  p_product_id uuid,
  p_event_type text,
  p_visitor_token uuid DEFAULT NULL::uuid,
  p_pre_order_id uuid DEFAULT NULL::uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.record_product_share_event($1, $2, $3, $4);
$function$;

CREATE OR REPLACE FUNCTION public.submit_public_contact(
  p_name text,
  p_email text,
  p_phone text,
  p_message text
)
RETURNS uuid
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.submit_public_contact($1, $2, $3, $4);
$function$;

CREATE OR REPLACE FUNCTION public.validate_agent_code(p_code text)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.validate_agent_code($1);
$function$;

REVOKE ALL ON FUNCTION public.record_agrilink_ad_event(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_product_share_event(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_public_contact(text,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.validate_agent_code(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.record_agrilink_ad_event(uuid,text,uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_product_share_event(uuid,text,uuid,uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_public_contact(text,text,text,text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.validate_agent_code(text) TO anon, authenticated, service_role;

COMMIT;
