\set ON_ERROR_STOP on

-- Unique fixture identities: the P2P history test runs earlier in this same replay.
-- This fixture targets receipt authorization, not the Auth profile-sync triggers.
-- Keep auth.users and public.users fixtures explicit so the test also runs in the
-- isolated SQL harness, which intentionally loads only the required schema slice.
ALTER TABLE auth.users DISABLE TRIGGER USER;
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('00000000-0000-4000-8000-000000000021','receipt-buyer-021@test.invalid','{"user_type":"comprador","full_name":"Receipt Buyer"}'::jsonb),
 ('00000000-0000-4000-8000-000000000022','receipt-beneficiary-022@test.invalid','{"user_type":"comprador","full_name":"Receipt Beneficiary"}'::jsonb);
ALTER TABLE auth.users ENABLE TRIGGER USER;

INSERT INTO public.users(id,full_name,user_type) VALUES
 ('00000000-0000-4000-8000-000000000021','Receipt Buyer','comprador'),
 ('00000000-0000-4000-8000-000000000022','Receipt Beneficiary','comprador');

INSERT INTO public.p2p_beneficiaries(id,user_id,status,verification_level)
VALUES ('10000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000022','active',2);

INSERT INTO public.p2p_beneficiary_accounts(
 id,beneficiary_id,channel,account_identifier,account_holder,currency,active,verified_at
) VALUES (
 '20000000-0000-4000-8000-000000000021',
 '10000000-0000-4000-8000-000000000021',
 'bank_transfer','123456789012','Titular P2P','AOA',true,now()
);

SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',false);

INSERT INTO public.p2p_orders(
 id,buyer_id,beneficiary_id,beneficiary_account_id,amount,currency,payment_channel,status
) VALUES (
 '30000000-0000-4000-8000-000000000021',
 '00000000-0000-4000-8000-000000000021',
 '10000000-0000-4000-8000-000000000021',
 '20000000-0000-4000-8000-000000000021',
 10000,'AOA','bank_transfer','created'
);

DO $snapshot$
DECLARE v jsonb;
BEGIN
 SELECT beneficiary_account_snapshot INTO v
 FROM public.p2p_orders
 WHERE id='30000000-0000-4000-8000-000000000021';

 IF v->>'account_identifier' <> '••••9012'
    OR v->>'account_last4' <> '9012' THEN
   RAISE EXCEPTION 'P2P account snapshot was not masked and captured';
 END IF;

END
$snapshot$;

INSERT INTO storage.objects(bucket_id,name)
VALUES (
 'financial-receipts',
 '00000000-0000-4000-8000-000000000021/p2p/30000000-0000-4000-8000-000000000021/AGR-P2P-TEST-aaaaaaaaaaaaaaaa-40000000-0000-4000-8000-000000000021.pdf'
);

SELECT public.archive_financial_receipt(
 'p2p',
 '30000000-0000-4000-8000-000000000021',
 '00000000-0000-4000-8000-000000000021/p2p/30000000-0000-4000-8000-000000000021/AGR-P2P-TEST-aaaaaaaaaaaaaaaa-40000000-0000-4000-8000-000000000021.pdf',
 repeat('a',64)
);

DO $archive$
BEGIN
 IF (SELECT count(*) FROM public.financial_receipt_archives
     WHERE receipt_type='p2p'
       AND entity_id='30000000-0000-4000-8000-000000000021'
       AND created_by='00000000-0000-4000-8000-000000000021') <> 1 THEN
   RAISE EXCEPTION 'P2P receipt archive row was not created for the authenticated creator';
 END IF;

 IF EXISTS (
   SELECT 1 FROM information_schema.columns
   WHERE table_schema='public' AND table_name='financial_receipt_archives'
     AND column_name IN ('owner_id','mime_type')
 ) OR NOT EXISTS (
   SELECT 1 FROM information_schema.columns
   WHERE table_schema='public' AND table_name='financial_receipt_archives'
     AND column_name='created_by'
 ) THEN
   RAISE EXCEPTION 'Financial receipt archive columns are not normalized';
 END IF;

 IF has_function_privilege('anon','public.archive_financial_receipt(text,uuid,text,text)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.archive_financial_receipt(text,uuid,text,text)','EXECUTE') THEN
   RAISE EXCEPTION 'Receipt archive RPC ACLs are not restricted';
 END IF;
END
$archive$;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
DO $participant_read$
BEGIN
 IF (SELECT count(*) FROM public.financial_receipt_archives
     WHERE entity_id='30000000-0000-4000-8000-000000000021') <> 1 THEN
   RAISE EXCEPTION 'The P2P buyer cannot read their archived financial receipt';
 END IF;
END
$participant_read$;
RESET ROLE;
COMMIT;
