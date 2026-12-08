# AgriLink P2P — Institutional custody, KYC and legal foundation

**Date:** 2026-12-09  
**Scope:** Web-first; mobile integration follows after the web flow.  
**Production migration:** `20261208233021_agrilink_institutional_custody_kyc_and_legal_terms_foundation`

## Decision
AgriLink uses model A: buyer transfers only to a verified AgriLink institutional account or to a safeguarding account operated by an authorized financial partner. A personal beneficiary account is not a valid custody destination.

## Production changes applied
- Added custody classification and independent two-person verification to `payment_authorized_recipients`.
- Updated `get_marketplace_payment_recipients(uuid)` to return only active, verified recipients with a completed institutional/authorized-partner custody review.
- Added private KYC case and append-only event tables. Only provider outcomes and match flags are stored; raw identity documents, document numbers, face images and biometric templates must remain with the KYC provider.
- Added a service-role-only provider result RPC. It accepts a case only when the document type is BI/national ID or passport and requires identity match, bank-account match, face match, liveness and low risk before the status can be `verified`.
- Added guards that prevent payout-beneficiary approval without verified KYC, and prevent P2P operators from going online without a verified bank account.
- Added versioned legal document and immutable acceptance tables/RPCs.
- Seeded the P2P terms as a **draft**, not a published contract.

## Safety gates
- No buyer payment destination is currently eligible for checkout. The production recipient rows have no verified custody classification. This is intentional until AgriLink supplies evidence for an account in its legal name or a licensed partner's safeguarding account.
- The existing bank recipient rows must not be represented as escrow/custody until legal ownership and authorization are verified.
- Do not release funds based on buyer-uploaded proof or beneficiary self-confirmation. Continue to require independent bank-credit reconciliation and evidence-backed delivery.
- No real-money E2E test is authorized by this migration.

## Remaining integrations before activation
1. Confirm AgriLink's registered legal name and provide an institutional bank account certificate, or contract a licensed PSP/bank with a safeguarding/escrow product and provide its authorization details.
2. Configure a KYC provider contract and server-side webhook verification secret. The database RPC is only the trusted backend ingestion point; it is not a public provider webhook.
3. Implement the web UI for identity verification, bank-account onboarding, KYC status, institutional-recipient custody review, and terms display/acceptance.
4. Have Angolan counsel review the draft terms, privacy notice, biometric processing, data retention and regulatory perimeter. Only then publish a version with a content SHA-256 and legal-review metadata.
5. Add automated integration tests for provider callbacks, two-person recipient verification, KYC gates, terms acceptance, payment reconciliation and delivery release.
6. Deploy the web UI through the existing AgriLink Vercel team and verify production routes.

## Legal and privacy controls
- KYC provider should perform document and face/liveness checks; AgriLink stores the provider reference, decision flags and audit trail only.
- Restrict raw identity artifacts and biometric media to the provider's secure environment. Never write them to public tables, application logs or public storage buckets.
- Publish terms only after legal review and proper privacy disclosures/consents.
- Requests from authorities must be handled through lawful process and recorded in an audit trail. The platform does not itself determine criminal liability.

## Validation
After deployment, verify that no non-institutional recipient is returned from checkout, KYC tables are inaccessible directly to browser roles, the provider-result RPC is executable only by `service_role`, and legal documents are returned to users only after publication.
