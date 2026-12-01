-- Suppliers do not approve the driver's freight quote. The buyer is the
-- commercial decision-maker for freight; the supplier flag remains non-blocking.
BEGIN;

ALTER TABLE public.freight_loads
  ALTER COLUMN supplier_quote_approved SET DEFAULT true;

UPDATE public.freight_loads
SET supplier_quote_approved = true
WHERE supplier_quote_approved IS DISTINCT FROM true;

CREATE OR REPLACE FUNCTION public.keep_supplier_freight_approval_nonblocking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.pre_order_id IS NOT NULL THEN
    NEW.supplier_quote_approved := true;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.keep_supplier_freight_approval_nonblocking()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_keep_supplier_freight_approval_nonblocking
  ON public.freight_loads;
CREATE TRIGGER trg_keep_supplier_freight_approval_nonblocking
  BEFORE INSERT OR UPDATE OF driver_quote_status ON public.freight_loads
  FOR EACH ROW
  EXECUTE FUNCTION public.keep_supplier_freight_approval_nonblocking();

COMMIT;
