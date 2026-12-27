-- Restore accepted supplier orders to the authenticated driver's dispatch feed
-- without granting drivers direct SELECT access to private preorder records.

CREATE OR REPLACE FUNCTION private.freight_load_preorder_is_accepted_for_driver_feed(
  p_freight_load_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.users u
      JOIN public.freight_loads fl
        ON fl.id = p_freight_load_id
      JOIN public.pre_orders po
        ON po.id = fl.pre_order_id
      WHERE u.id = auth.uid()
        AND u.user_type::text = 'motorista'
        AND u.email_verified IS TRUE
        AND po.status::text = 'accepted'
    );
$function$;

REVOKE ALL ON FUNCTION private.freight_load_preorder_is_accepted_for_driver_feed(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.freight_load_preorder_is_accepted_for_driver_feed(uuid)
  TO authenticated;

CREATE OR REPLACE VIEW public.driver_available_freight_loads
WITH (security_invoker = true)
AS
SELECT fl.*
FROM public.freight_loads fl
WHERE fl.status::text IN ('available', 'open', 'agendado')
  AND fl.driver_id IS NULL
  AND (
    fl.pre_order_id IS NULL
    OR private.freight_load_preorder_is_accepted_for_driver_feed(fl.id)
  )
  AND NOT public.freight_load_has_active_proposal(fl.id);

GRANT SELECT ON public.driver_available_freight_loads TO authenticated;

COMMENT ON FUNCTION private.freight_load_preorder_is_accepted_for_driver_feed(uuid) IS
  'Returns only whether a linked preorder is accepted for a verified motorista; does not expose preorder data.';
COMMENT ON VIEW public.driver_available_freight_loads IS
  'Only unassigned freight loads with an accepted linked preorder and no buyer-selected or assigned proposal. Preorder status is checked through a narrow SECURITY DEFINER boolean helper so drivers do not need direct preorder SELECT access.';

NOTIFY pgrst, 'reload schema';
