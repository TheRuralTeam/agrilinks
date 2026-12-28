---
name: agrilink-unitel-payments
description: Implement, audit, test and operate Unitel Money Buy Goods (incoming payments) and KWIK B2C (bank payouts) in AgriLink. Use whenever changing checkout, payment intents, Unitel API calls, callbacks, reconciliation, payout, custody or financial ledgers.
---

# AgriLink Unitel Payments Engineering Skill

## Mission and invariants

Own the complete Unitel integration without weakening AgriLink's marketplace custody model. Treat all operations as real-money operations.

- Buy Goods is the incoming collection flow. KWIK B2C is an outgoing bank-transfer flow. Never interchange their request contracts, identifiers, credentials or status semantics.
- A buyer pays AgriLink once for the approved product + freight total. Funds remain held; supplier, driver and platform allocations stay blocked until buyer receipt and the existing release gate.
- Never credit a wallet or mark an order paid from an HTTP 200, a request-accepted response, a buyer screenshot, or an unverified callback.
- Every money mutation must be idempotent, auditable, concurrency-safe and recoverable after timeout.
- Never auto-retry an ambiguous result. Query the provider first.
- Never hardcode credentials, Short Codes, operator PINs, callback URLs, QAS/production hosts or customer phone numbers. Use Supabase secrets.
- Never enable a production provider, initiate a real transfer, release funds, or switch test_mode off as a test shortcut.

## Required discovery before changing code

1. Read the current Unitel API Partners v4.7 and KWIK B2C documents from the AgriLink Library. Prefer the partner-specific documents over third-party examples.
2. Inspect GitHub `main`, deployed Supabase Edge Function versions, migration history, RLS, triggers, payment tables and provider settings. Report branch/production drift before changing either.
3. Inspect the full lifecycle: checkout UI → Edge Function → payment_intents/payment_attempts → provider request → callback/status query → SQL settlement → pre_order payment state → immutable financial snapshot → blocked allocations → buyer receipt → release.
4. Read current Supabase and Postgres security/performance guidance before changing Edge Functions or SQL.
5. Do not infer that a value beginning `AG_` is a merchant Short Code or secret. In the Unitel v4.7 examples, `AG_...` is the format of a Unitel-generated `ConversationID`; map any supplied value only after identifying its field and provenance.

## Buy Goods v4.7 contract

Use the asynchronous endpoint:
`POST https://apigateway.unitel.co.ao:8343/v2/partners/1.0.0/buyGoods_async`

Headers:
- `Content-Type: application/json`
- `Accept: application/json`
- OAuth bearer token according to the partner's actual subscription configuration.

Request root and fields must follow the document:
- `BuyGoodRec.Timestamp`: UTC `yyyyMMddHHmmss`.
- `BuyGoodRec.OriginatorConversationID`: unique merchant-generated ID for this payment attempt.
- `BuyGoodRec.IdentityRec.Initiator.IdentifierType`: 12 (document default).
- `BuyGoodRec.IdentityRec.Initiator.Identifier`: Unitel-assigned operator identifier.
- `BuyGoodRec.IdentityRec.Initiator.SecurityCredential`: encrypted operator PIN supplied by Unitel.
- `BuyGoodRec.IdentityRec.Initiator.ShortCode`: merchant identifier supplied by Unitel.
- `BuyGoodRec.IdentityRec.PrimaryParty.IdentifierType`: 1 (document default).
- `BuyGoodRec.IdentityRec.PrimaryParty.Identifier`: buyer's Unitel Money MSISDN.
- `BuyGoodRec.IdentityRec.ReceiverParty.IdentifierType`: 4 (document default).
- `BuyGoodRec.IdentityRec.ReceiverParty.Identifier`: AgriLink organization Short Code.
- `BuyGoodRec.TransactionRequest.Parameters.Amount`: exact checkout amount, decimal string.
- `BuyGoodRec.TransactionRequest.Parameters.Currency`: `AOA`.
- `BuyGoodRec.ReferenceData.ReferenceItem`: `POSDeviceID` and `Callback`.
- `BuyGoodRec.Remark`: bounded payment description.

The document's OAuth section only states that tokens last one hour and shows illustrative local cURL examples for `password` and `client_credentials` grants. The localhost token URL is not a production endpoint. Configure the actual token URL, grant, consumer credentials and any operator credentials from AgriLink's partner material; never infer them from the diagram.

### Buy Goods response semantics

- `Response.ResponseCode = 0` means the request was accepted for processing, not that money was received.
- A callback may contain `ResultBuyGoods` with `OriginatorConversationID`, `ConversationID`, `ResultType`, `ResultCode`, `ResultDesc`, and `TransactionResult.TransactionID`.
- Error callbacks may use a generic `Result` object. Parse both documented shapes without treating an uncorrelated result as authoritative.
- Callback payloads are not cryptographically authenticated in the partner document. Treat callback delivery only as a signal. Before settlement, perform an authenticated Unitel `QueryTransactionStatus` request for the exact original conversation and verify the final transaction status, receipt, amount/currency where returned, and matching intent.
- Query Transaction Status uses `POST https://apigateway.unitel.co.ao:8343/v2/partners/1.0.0/queryTransactionStatus_sync`, request root `QueryTransactionStatus`, `IdentityRec`, and `QueryTransactionStatusRequest.OriginalConversationID`. The documented response uses `QueryTransStatusRs.Transaction.TransactionStatus` and `ReceiptNumber`; only a provider-confirmed completed state can settle.
- A missing callback, timeout, malformed response, response-code mismatch, conversation mismatch, amount mismatch or status-query failure is `reconciliation_required`, never a decline and never an automatic retry.
- Use Organization Statement / Balance APIs as secondary reconciliation evidence. A balance change alone does not prove which order was paid. Match the specific transaction and correlate `TransactionID` / receipt with the statement index when the Unitel contract confirms the mapping.

## KWIK B2C contract

- Endpoint: configured `{BASE_URL}/v1/sti/partners/kwik_b2c`; the PDF does not supply the concrete QAS/production host.
- Request root: `IndividualB2CPaymentKWIK`; use the exact document fields `OriginatorConversationID`, `Timestamp`, `Identity.Initiator.ShortCode`, `TransactionRequest.Parameters.Amount`, `Currency: AOA`, and the verified beneficiary `IBAN`.
- Headers documented: JSON content type and accept. Do not invent OAuth, signatures, certificates or extra headers if the partner contract does not specify them.
- HTTP 200 alone is not success. Interpret the documented `ResultCode` and require a matching `OriginatorConversationID` and transaction reference.
- Timeout/HTTP 500/unknown correlation => reconciliation required; no automatic retry. A definitive provider decline may be retried manually after correction.
- Validate Angolan IBAN format and ISO 13616 mod-97 checksum. Never expose full IBAN in browser logs or audit views.

## Persistence and state machine

Use a durable intent before calling Unitel. Enforce a unique idempotency key and one unresolved attempt per order/payout. Persist a request hash and a redacted provider response; keep secrets and full bank identifiers out of logs.

Suggested states:
- `created`: local intent exists, no provider call started.
- `pending`: Unitel accepted the request; customer authorization / callback is pending.
- `processing`: provider confirms processing.
- `succeeded`: only after authenticated status query and exact intent/amount/currency/merchant correlation.
- `failed`: definitive provider rejection correlated to this attempt.
- `reconciliation_required`: outcome ambiguous, callback untrusted, persistence failure or contradictory evidence.
- `cancelled` / `expired`: only when supported by authoritative provider evidence or controlled local expiry.

Webhook/callback handling:
1. Bound body size and parse defensively.
2. Persist callback ID/body hash before side effects; deduplicate identical callbacks.
3. Reject conflicting payload reuse and stale/out-of-order events.
4. Correlate by `OriginatorConversationID`; do not trust a supplied order ID.
5. Query Unitel status server-to-server using OAuth and the original conversation.
6. Compare merchant, amount, currency, receiver, receipt/transaction ID and intent state.
7. In one database transaction, mark intent/attempt, update the pre-order payment state and create the immutable allocation snapshot/blocked allocations.
8. Return success to Unitel only after durable receipt; repeated callback must return the same outcome without duplicate financial effects.

## Marketplace settlement gates

- Preserve the existing checkout gates: accepted pre-order, final driver quote approved by buyer and supplier, central commission settings, verified AgriLink custody recipient and exact product + freight total.
- The financial snapshot must include buyer, supplier, driver, product, freight, gross amounts, central commission rates/amounts, recipient and currency.
- On confirmed incoming payment, mark the intent and pre-order paid and create supplier/driver/platform allocations as blocked. Do not release them.
- Release remains exclusively behind the existing buyer-confirmed delivery/receipt and reconciliation rules.
- Manual bank reconciliation must remain available for bank transfer; it must not be confused with a provider-confirmed Unitel Money payment.
- Never reuse wallet-only settlement RPCs for marketplace intents with a null wallet.

## Verification matrix

Run deterministic tests for:
- correct request shape and UTC timestamp;
- AOA amount normalization and phone/Short Code validation;
- accepted request vs final success distinction;
- callback success, generic error callback, duplicate callback and conflicting duplicate;
- callback before intent persistence, delayed callback and out-of-order callback;
- status query Completed, pending, failed, unknown and malformed;
- wrong OriginatorConversationID, wrong receiver, wrong amount and wrong currency;
- timeout before/after Unitel may have accepted the request;
- DB write failure after provider success;
- simultaneous checkout attempts and idempotency-key reuse;
- RLS, JWT/admin permissions, service-role-only RPCs and secret redaction;
- allocations remain blocked until buyer receipt; duplicate callback creates no duplicate allocation;
- KWIK success, definitive decline, timeout, HTTP 422, invalid IBAN and manual retry restrictions.

Run unit tests, Deno checks, TypeScript/build, SQL migration replay on a clean database, production migration comparison and Supabase advisors. Test QAS before any production configuration. Never use live funds for a test.

## External skill references

Use payment-engineering guardrails as a review checklist for idempotent mutations, reliable webhooks, ledgers, reconciliation and explicit state machines. Treat third-party skills as guidance, not as the Unitel contract. The Unitel v4.7 and KWIK B2C documents plus AgriLink's actual deployed schema remain the source of truth.
