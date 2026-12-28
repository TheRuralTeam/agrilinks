import { normalizePaymentAmount } from "../payments/money.ts";

export type UnitelKwikB2COutcome = "succeeded" | "failed" | "reconciliation_required";

export interface UnitelKwikB2CRequestInput {
  originatorConversationId: string;
  timestamp: string;
  shortCode: string;
  amount: string;
  iban: string;
}

export interface UnitelKwikB2CResult {
  outcome: UnitelKwikB2COutcome;
  originatorConversationId: string;
  conversationId: string | null;
  resultType: string | null;
  resultCode: string | null;
  resultDescription: string | null;
  transactionId: string | null;
  receiverIban: string | null;
  receiverName: string | null;
  debtorIban: string | null;
}

const cleanText = (value: unknown, max = 240): string | null =>
  typeof value === "string" && value.trim().length > 0
    ? value.trim().slice(0, max)
    : typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : null;

/** Validates an Angolan IBAN using the ISO 13616 mod-97 checksum. */
export function isValidAngolaIban(value: string): boolean {
  const iban = value.replace(/[\s-]/g, "").toUpperCase();
  if (!/^AO\d{23}$/.test(iban)) return false;

  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const character of rearranged) {
    const expanded = character >= "A" && character <= "Z"
      ? String(character.charCodeAt(0) - 55)
      : character;
    for (const digit of expanded) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }
  return remainder === 1;
}

export function createUnitelKwikOriginatorId(): string {
  return `AGK-${crypto.randomUUID()}`;
}

export function buildUnitelKwikB2CRequest(input: UnitelKwikB2CRequestInput) {
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(input.originatorConversationId)) {
    throw new Error("INVALID_ORIGINATOR_CONVERSATION_ID");
  }
  if (!/^\d{14}$/.test(input.timestamp)) {
    throw new Error("INVALID_UNITEL_TIMESTAMP");
  }
  if (!/^\d{3,12}$/.test(input.shortCode)) {
    throw new Error("INVALID_UNITEL_SHORT_CODE");
  }

  const amount = normalizePaymentAmount(input.amount);
  if (!isValidAngolaIban(input.iban)) throw new Error("INVALID_BENEFICIARY_IBAN");

  return {
    IndividualB2CPaymentKWIK: {
      OriginatorConversationID: input.originatorConversationId,
      Timestamp: input.timestamp,
      Identity: {
        Initiator: {
          ShortCode: input.shortCode,
        },
      },
      TransactionRequest: {
        Parameters: {
          Amount: amount,
          Currency: "AOA",
          IBAN: input.iban.replace(/[\s-]/g, "").toUpperCase(),
        },
      },
    },
  };
}

/**
 * The KWIK B2C document defines a BASE_URL placeholder, not a production host.
 * This helper therefore accepts only an explicitly configured HTTPS base URL.
 */
export function buildUnitelKwikB2CUrl(baseUrl: string): string {
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" || base.username || base.password) {
    throw new Error("UNITEL_KWIK_BASE_URL_MUST_USE_HTTPS");
  }
  const path = "/v1/sti/partners/kwik_b2c";
  return `${base.origin}${path}`;
}

/**
 * HTTP status is deliberately not accepted here: the business result is ResultCode.
 * Missing/mismatched response data is ambiguous and must be reconciled, never retried
 * automatically or interpreted as a failed/successful transfer.
 */
export function parseUnitelKwikB2CResult(
  payload: unknown,
  expectedOriginatorConversationId: string,
): UnitelKwikB2CResult {
  const root = payload && typeof payload === "object"
    ? payload as Record<string, unknown>
    : {};
  const result = root.Result && typeof root.Result === "object"
    ? root.Result as Record<string, unknown>
    : {};

  const originatorConversationId = cleanText(result.OriginatorConversationID, 100) ?? "";
  const resultCode = cleanText(result.ResultCode, 80);
  const matchesOriginator = originatorConversationId === expectedOriginatorConversationId;

  let outcome: UnitelKwikB2COutcome = "reconciliation_required";
  if (matchesOriginator && resultCode === "0") outcome = "succeeded";
  else if (matchesOriginator && resultCode !== null) outcome = "failed";

  return {
    outcome,
    originatorConversationId,
    conversationId: cleanText(result.ConversationID, 160),
    resultType: cleanText(result.ResultType, 80),
    resultCode,
    resultDescription: cleanText(result.ResultDesc, 500),
    transactionId: cleanText(result.TransactionID, 160),
    receiverIban: cleanText(result.ReceiverIBAN, 40),
    receiverName: cleanText(result.ReceiverPtyNm, 160),
    debtorIban: cleanText(result.DbtrAcctIdIBAN, 40),
  };
}

/** A timeout or transport failure is an unknown outcome, not a failed payout. */
export function unitelKwikTransportFailureOutcome(): UnitelKwikB2COutcome {
  return "reconciliation_required";
}
