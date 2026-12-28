import { describe, expect, it } from "vitest";
import {
  buildUnitelKwikB2CRequest,
  buildUnitelKwikB2CUrl,
  isValidAngolaIban,
  parseUnitelKwikB2CResult,
  unitelKwikTransportFailureOutcome,
} from "../../../supabase/functions/_shared/payouts/unitelKwikB2C";

const validIban = "AO06006200000058308110159";
const originator = "AGK-20261228-000001";

describe("Unitel KWIK B2C contract", () => {
  it("validates Angolan IBAN checksum", () => {
    expect(isValidAngolaIban(validIban)).toBe(true);
    expect(isValidAngolaIban("AO06006200000058308110150")).toBe(false);
    expect(isValidAngolaIban("PT50000201231234567890154")).toBe(false);
  });

  it("builds the exact documented request shape", () => {
    expect(buildUnitelKwikB2CRequest({
      originatorConversationId: originator,
      timestamp: "20261228213000",
      shortCode: "99926",
      amount: "10000",
      iban: validIban,
    })).toEqual({
      IndividualB2CPaymentKWIK: {
        OriginatorConversationID: originator,
        Timestamp: "20261228213000",
        Identity: { Initiator: { ShortCode: "99926" } },
        TransactionRequest: {
          Parameters: {
            Amount: "10000.00",
            Currency: "AOA",
            IBAN: validIban,
          },
        },
      },
    });
  });

  it("rejects invalid amount, shortcode, timestamp and IBAN before a request", () => {
    const base = {
      originatorConversationId: originator,
      timestamp: "20261228213000",
      shortCode: "99926",
      amount: "10000",
      iban: validIban,
    };
    expect(() => buildUnitelKwikB2CRequest({ ...base, amount: "-10" })).toThrow();
    expect(() => buildUnitelKwikB2CRequest({ ...base, shortCode: "99926x" })).toThrow();
    expect(() => buildUnitelKwikB2CRequest({ ...base, timestamp: "2026-12-28" })).toThrow();
    expect(() => buildUnitelKwikB2CRequest({ ...base, iban: "AO00000000000000000000000" })).toThrow();
  });

  it("requires an explicitly configured HTTPS base URL", () => {
    expect(buildUnitelKwikB2CUrl("https://qas.example")).toBe(
      "https://qas.example/v1/sti/partners/kwik_b2c",
    );
    expect(() => buildUnitelKwikB2CUrl("http://qas.example")).toThrow();
  });

  it("uses ResultCode rather than HTTP status to determine business outcome", () => {
    const success = parseUnitelKwikB2CResult({
      Result: {
        OriginatorConversationID: originator,
        ConversationID: "AG_123",
        ResultCode: "0",
        ResultDesc: "Success",
        TransactionID: "123456789",
      },
    }, originator);
    expect(success.outcome).toBe("succeeded");
    expect(success.transactionId).toBe("123456789");

    const failed = parseUnitelKwikB2CResult({
      Result: {
        OriginatorConversationID: originator,
        ResultCode: "4005",
        ResultDesc: "Failed",
      },
    }, originator);
    expect(failed.outcome).toBe("failed");
  });

  it("does not classify missing or mismatched responses as a final result", () => {
    expect(parseUnitelKwikB2CResult({}, originator).outcome).toBe("reconciliation_required");
    expect(parseUnitelKwikB2CResult({
      Result: { OriginatorConversationID: "OTHER", ResultCode: "0" },
    }, originator).outcome).toBe("reconciliation_required");
    expect(unitelKwikTransportFailureOutcome()).toBe("reconciliation_required");
  });
});
