-- Ensure driver freight-price proposals are delivered as freight-quote notifications
-- and deep-link buyers to the order approval panel.
CREATE OR REPLACE FUNCTION public.normalize_buyer_freight_quote_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.metadata ? 'freight_load_id'
    AND NEW.title = 'Preço de transporte para aprovação'
    AND NEW.type IN ('pre_order', 'freight_quote') THEN
    NEW.type := 'freight_quote';
    NEW.metadata := coalesce(NEW.metadata, '{}'::jsonb)
      || jsonb_build_object('path', '/perfil?tab=orders');
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.normalize_buyer_freight_quote_notification()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_normalize_buyer_freight_quote_notification
  ON public.notifications;

CREATE TRIGGER trg_normalize_buyer_freight_quote_notification
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_buyer_freight_quote_notification();

-- Repair proposals already created by the current production RPC.
UPDATE public.notifications
SET type = 'freight_quote',
    metadata = coalesce(metadata, '{}'::jsonb)
      || jsonb_build_object('path', '/perfil?tab=orders')
WHERE type = 'pre_order'
  AND title = 'Preço de transporte para aprovação'
  AND metadata ? 'freight_load_id';
