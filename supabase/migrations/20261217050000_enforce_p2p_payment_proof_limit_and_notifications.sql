-- Enforce a strict 3 MiB buyer payment-proof limit and notify only the parties
-- associated with the exact P2P purchase. The proof remains private and is not
-- treated as independent bank-credit confirmation.
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'p2p-payment-proofs',
  'p2p-payment-proofs',
  false,
  3145728,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 3145728,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS private.p2p_payment_proof_notification_deliveries (
  p2p_order_id uuid NOT NULL REFERENCES public.p2p_orders(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type = 'p2p.payment.proof_submitted'),
  delivered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (p2p_order_id, recipient_user_id, event_type)
);
ALTER TABLE private.p2p_payment_proof_notification_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.p2p_payment_proof_notification_deliveries FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.notify_p2p_payment_proof_submitted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_product_name text := 'Produto da encomenda';
  v_quantity text := 'não especificada';
  v_amount text;
  v_currency text;
BEGIN
  IF NEW.status IS DISTINCT FROM 'payment_submitted'
    OR OLD.status IS NOT DISTINCT FROM NEW.status
    OR NEW.buyer_payment_proof_path IS NULL
    OR NEW.pre_order_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT
    coalesce(nullif(btrim(product.product_type), ''), 'Produto da encomenda'),
    pre_order.quantity::text
  INTO v_product_name, v_quantity
  FROM public.pre_orders pre_order
  LEFT JOIN public.products product ON product.id = pre_order.product_id
  WHERE pre_order.id = NEW.pre_order_id;

  v_amount := to_char(NEW.amount, 'FM999999999999990D00');
  v_currency := btrim(NEW.currency::text);

  WITH related_recipients AS (
    SELECT beneficiary.user_id AS user_id
    FROM public.p2p_beneficiaries beneficiary
    WHERE beneficiary.id = NEW.beneficiary_id

    UNION

    SELECT app_user.id
    FROM public.users app_user
    WHERE app_user.is_root_admin IS TRUE

    UNION

    SELECT permission.user_id
    FROM public.admin_permissions permission
    WHERE permission.permission = 'manage_payments'::public.admin_permission

    UNION

    SELECT product.user_id
    FROM public.pre_orders pre_order
    JOIN public.products product ON product.id = pre_order.product_id
    WHERE pre_order.id = NEW.pre_order_id

    UNION

    SELECT load.driver_id
    FROM public.freight_loads load
    WHERE load.pre_order_id = NEW.pre_order_id
      AND load.driver_id IS NOT NULL
  ),
  new_deliveries AS (
    INSERT INTO private.p2p_payment_proof_notification_deliveries (
      p2p_order_id, recipient_user_id, event_type
    )
    SELECT NEW.id, recipient.user_id, 'p2p.payment.proof_submitted'
    FROM related_recipients recipient
    WHERE recipient.user_id IS NOT NULL
    ON CONFLICT (p2p_order_id, recipient_user_id, event_type) DO NOTHING
    RETURNING recipient_user_id
  )
  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  SELECT
    delivery.recipient_user_id,
    'p2p_payment_proof_submitted',
    'Pagamento comunicado',
    format(
      'O comprador comunicou o pagamento de %s (%s) — %s %s. Aguarda confirmação financeira independente.',
      v_product_name, v_quantity, v_amount, v_currency
    ),
    jsonb_build_object(
      'event_key', 'p2p.payment.proof_submitted',
      'p2p_order_id', NEW.id,
      'pre_order_id', NEW.pre_order_id,
      'product_name', v_product_name,
      'quantity', v_quantity,
      'amount', NEW.amount,
      'currency', v_currency,
      'payment_status', 'payment_submitted',
      'financial_confirmation_required', true
    )
  FROM new_deliveries delivery;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.notify_p2p_payment_proof_submitted() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_notify_p2p_payment_proof_submitted ON public.p2p_orders;
CREATE TRIGGER trg_notify_p2p_payment_proof_submitted
AFTER UPDATE OF status ON public.p2p_orders
FOR EACH ROW
WHEN (NEW.status = 'payment_submitted' AND OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION private.notify_p2p_payment_proof_submitted();

COMMIT;
