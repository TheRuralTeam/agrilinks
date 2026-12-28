import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildUnitelBuyGoodsRequest,
  buildUnitelBuyGoodsUrl,
  buildUnitelQueryTransactionStatusRequest,
  buildUnitelQueryTransactionStatusUrl,
  createUnitelOriginatorConversationId,
  formatUnitelTimestamp,
  getUnitelAccessToken,
  normalizeAngolaUnitelMsisdn,
  parseUnitelBuyGoodsAcceptance,
  parseUnitelBuyGoodsCallback,
  parseUnitelQueryTransactionStatus,
  resetUnitelOAuthTokenCacheForTests,
  unitelBuyGoodsTransportFailureOutcome,
} from "../../../supabase/functions/_shared/payments/unitelBuyGoods";

const originator = "AGL-123e4567-e89b-42d3-a456-426614174000";
const base = {
  originatorConversationId: originator,
  timestamp: "20261228213000",
  operatorIdentifier: "agrilink_operator",
  securityCredential: "encrypted-operator-pin",
  merchantShortCode: "00001708",
  customerMsisdn: "+244 923 456 789",
  receiverShortCode: "00001708",
  amount: "12500",
  posDeviceId: "AGRILINK-ONLINE",
  callbackUrl: "https://example.supabase.co/functions/v1/payment-webhook/unitel_money",
};

afterEach(() => resetUnitelOAuthTokenCacheForTests());

describe("Unitel Money Buy Goods v4.7", () => {
  it("formats UTC timestamps and generates unique merchant references", () => {
    expect(formatUnitelTimestamp(new Date("2026-12-28T21:30:00.000Z"))).toBe("20261228213000");
    expect(createUnitelOriginatorConversationId()).toMatch(/^AGL-[0-9a-f-]{36}$/i);
  });

  it("normalizes Angolan Unitel MSISDN values", () => {
    expect(normalizeAngolaUnitelMsisdn("+244 923 456 789")).toBe("923456789");
    expect(normalizeAngolaUnitelMsisdn("00244923456789")).toBe("923456789");
    expect(() => normalizeAngolaUnitelMsisdn("91234")).toThrow("INVALID_UNITEL_MSISDN");
  });

  it("builds the documented asynchronous BuyGoodRec request shape", () => {
    expect(buildUnitelBuyGoodsRequest(base)).toEqual({
      BuyGoodRec: {
        Timestamp: base.timestamp,
        OriginatorConversationID: originator,
        IdentityRec: {
          Initiator: {
            IdentifierType: 12,
            Identifier: "agrilink_operator",
            SecurityCredential: "encrypted-operator-pin",
            ShortCode: "00001708",
          },
          PrimaryParty: { IdentifierType: 1, Identifier: "923456789" },
          ReceiverParty: { IdentifierType: 4, Identifier: "00001708" },
        },
        TransactionRequest: {
          Parameters: { Amount: "12500.00", Currency: "AOA" },
        },
        ReferenceData: {
          ReferenceItem: [
            { Key: "POSDeviceID", Value: "AGRILINK-ONLINE" },
            {
              Key: "Callback",
              Value: "https://example.supabase.co/functions/v1/payment-webhook/unitel_money",
            },
          ],
        },
      },
    });
  });

  it("rejects malformed identifiers, timestamp, amounts and non-HTTPS callbacks", () => {
    expect(() => buildUnitelBuyGoodsRequest({ ...base, merchantShortCode: "00001708x" })).toThrow();
    expect(() => buildUnitelBuyGoodsRequest({ ...base, timestamp: "2026-12-28" })).toThrow();
    expect(() => buildUnitelBuyGoodsRequest({ ...base, amount: "-1" })).toThrow();
    expect(() => buildUnitelBuyGoodsRequest({ ...base, callbackUrl: "http://example.com/callback" })).toThrow();
  });

  it("uses the documented Buy Goods and QueryTransactionStatus endpoints", () => {
    expect(buildUnitelBuyGoodsUrl()).toBe(
      "https://apigateway.unitel.co.ao:8343/v2/partners/1.0.0/buyGoods_async",
    );
    expect(buildUnitelQueryTransactionStatusUrl()).toBe(
      "https://apigateway.unitel.co.ao:8343/v2/partners/1.0.0/queryTransactionStatus_sync",
    );
  });

  it("builds a correlated QueryTransactionStatus request", () => {
    expect(buildUnitelQueryTransactionStatusRequest({
      originatorConversationId: "AGL-query-12345678",
      timestamp: base.timestamp,
      operatorIdentifier: base.operatorIdentifier,
      securityCredential: base.securityCredential,
      merchantShortCode: base.merchantShortCode,
      originalConversationId: originator,
      remark: "Confirmar pagamento AgriLink",
    })).toEqual({
      QueryTransactionStatus: {
        Timestamp: base.timestamp,
        OriginatorConversationID: "AGL-query-12345678",
        IdentityRec: {
          Initiator: {
            IdentifierType: 12,
            Identifier: base.operatorIdentifier,
            SecurityCredential: base.securityCredential,
            ShortCode: base.merchantShortCode,
          },
        },
        QueryTransactionStatusRequest: { OriginalConversationID: originator },
        Remark: "Confirmar pagamento AgriLink",
      },
    });
  });

  it("treats ResponseCode zero as accepted, not paid", () => {
    const result = parseUnitelBuyGoodsAcceptance({
      Response: {
        OriginatorConversationID: originator,
        ConversationID: "AG_20261228_70100d8f9c99ffa320fe",
        ResponseCode: 0,
        ResponseDesc: "Accept the service request successfully.",
        ServiceStatus: 0,
      },
    }, originator);
    expect(result.outcome).toBe("accepted_pending");
    expect(result.conversationId).toBe("AG_20261228_70100d8f9c99ffa320fe");
  });

  it("does not accept an uncorrelated or incomplete API response", () => {
    expect(parseUnitelBuyGoodsAcceptance({}, originator).outcome).toBe("reconciliation_required");
    expect(parseUnitelBuyGoodsAcceptance({
      Response: { OriginatorConversationID: "OTHER", ResponseCode: 0 },
    }, originator).outcome).toBe("reconciliation_required");
  });

  it("parses both documented callback shapes without treating them as settlement", () => {
    expect(parseUnitelBuyGoodsCallback({
      ResultBuyGoods: {
        OriginatorConversationID: originator,
        ConversationID: "AG_20261228_70100d8f9c99ffa320fe",
        ResultType: 0,
        ResultCode: 0,
        ResultDesc: "Process service request successfully.",
        TransactionResult: { TransactionID: "BAH300P2NX" },
      },
    })).toMatchObject({
      originatorConversationId: originator,
      resultCode: "0",
      transactionId: "BAH300P2NX",
    });

    expect(parseUnitelBuyGoodsCallback({
      Result: {
        OriginatorConversationID: originator,
        ResultCode: 3015,
        ResultDesc: "MSISDN verification failed.",
      },
    })).toMatchObject({ originatorConversationId: originator, resultCode: "3015" });
  });

  it("settles only after an authenticated query reports Completed", () => {
    expect(parseUnitelQueryTransactionStatus({
      QueryTransStatusRs: {
        ResultType: 0,
        ResultCode: 0,
        ResultDesc: "Process service request successfully.",
        Transaction: {
          BOCompletedTime: "20261228213000",
          ReceiptNumber: "9KM2005EOO",
          TransactionStatus: "Completed",
        },
      },
    })).toMatchObject({ outcome: "succeeded", receiptNumber: "9KM2005EOO" });

    expect(parseUnitelQueryTransactionStatus({
      QueryTransStatusRs: { ResultCode: 0, Transaction: { TransactionStatus: "Pending" } },
    }).outcome).toBe("reconciliation_required");

    expect(parseUnitelQueryTransactionStatus({
      QueryTransactionStatusResult: { ResultCode: 3011, ResultDesc: "Not found" },
    }).outcome).toBe("reconciliation_required");

    expect(unitelBuyGoodsTransportFailureOutcome()).toBe("reconciliation_required");
  });

  it("requests and caches OAuth tokens without exposing credentials", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      access_token: "token-for-test",
      expires_in: 3600,
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    const config = {
      tokenUrl: "https://oauth.example/token",
      consumerKey: "consumer-key",
      consumerSecret: "consumer-secret",
      grantType: "client_credentials" as const,
    };

    await expect(getUnitelAccessToken(config, fetcher, 1_000)).resolves.toBe("token-for-test");
    await expect(getUnitelAccessToken(config, fetcher, 2_000)).resolves.toBe("token-for-test");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [, init] = fetcher.mock.calls[0];
    expect(init?.headers).toMatchObject({
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    });
    expect(String(init?.body)).toBe("grant_type=client_credentials");
  });

  it("supports password grant only when the partner credentials are supplied", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      access_token: "password-grant-token",
      expires_in: 3600,
    }), { status: 200 }));
    await expect(getUnitelAccessToken({
      tokenUrl: "https://oauth.example/token",
      consumerKey: "consumer-key",
      consumerSecret: "consumer-secret",
      grantType: "password",
      username: "partner-user",
      password: "partner-password",
    }, fetcher, 1_000)).resolves.toBe("password-grant-token");
    expect(String(fetcher.mock.calls[0][1]?.body)).toContain("username=partner-user");
  });
});
