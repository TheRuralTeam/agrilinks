BEGIN;

-- P2P is locked pending a real custody provider. Prevent legacy admin RPCs
-- from bypassing the new independent verification and manage_payments flow.
REVOKE ALL ON FUNCTION public.admin_add_p2p_beneficiary_account(
  uuid, text, text, text, text, numeric
) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.admin_review_p2p_beneficiary_application(
  uuid, text, text, numeric, numeric, numeric, integer
) FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
