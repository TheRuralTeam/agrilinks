import { normalizePaymentAmount } from "./money.ts";

export type UnitelBuyGoodsOutcome =
  | "accepted_pending"
  | "succeeded"
  | "failed"
  | "reconciliation_required";

export interface UnitelBuyGoodsRequestInput {
  originatorConversationId: string;
  timestamp: string;
  operatorIdentifier: string;
  securityCredential: string;
  merchantShortCode: string;
  customerMsisdn: string;
  receiverShortCode: string;
  amount: string;
  posDeviceId: string;
  callbackUrl: string;
  remark: string;
}

export interface UnitelOAuthConfig {
  tokenUrl: string;
  consumerKey: string;
  consumerSecret: string;
  grantType: "client_credentials" | "password";
  username?: string;
  password?: string;
}

export interface UnitelBuyGoodsAcceptance {
  outcome: UnitelBuyGoodsOutcome;
  originatorConversationId: string;
  conversationId: string | null;
  responseCode: string | null;
  responseDescription: string | null;
  serviceStatus: string | null;
}

export interface UnitelBuyGoodsCallback {
  originatorConversationId: string;
  conversationId: string | null;
  resultType: string | null;
  resultCode: string | null;
  resultDescription: string | null;
  transactionId: string | null;
}

export interface UnitelTransactionStatus {
  outcome: UnitelBuyGoodsOutcome;
  resultCode: string | null;
  resultDescription: string | null;
  transactionStatus: string | null;
  receiptNumber: string | null;
}

const cleanText = (value: unknown, max = 240): string | null =>
  typeof value === "string" && value.trim().length > 0
    ? value.trim().slice(0, max)
    : typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : null;

const assertHttpsUrl = (value: string, errorCode: string): URL => {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error(errorCode);
  }
  return url;
};

export function formatUnitelTimestamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join("");
}

export function createUnitelOriginatorConversationId(): string {
  return `AGL-${crypto.randomUUID()}`;
}

export function normalizeAngolaUnitelMsisdn(value: string): string {
  let phone = value.replace(/[\s()-]/g, "");
  if (phone.startsWith("+244")) phone = phone.slice(4);
  else if (phone.startsWith("00244")) phone = phone.slice(5);
  if (!/^9\d{8}$/.test(phone)) throw new Error("INVALID_UNITEL_MSISDN");
  return phone;
}

/** Build the exact v4.7 asynchronous Buy Goods contract. */
export function buildUnitelBuyGoodsRequest(input: UnitelBuyGoodsRequestInput) {
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(input.originatorConversationId)) {
    throw new Error("INVALID_ORIGINATOR_CONVERSATION_ID");
  }
  if (!/^\d{14}$/.test(input.timestamp)) throw new Error("INVALID_UNITEL_TIMESTAMP");
  if (!input.operatorIdentifier.trim() || input.operatorIdentifier.length > 120) {
    throw new Error("INVALID_UNITEL_OPERATOR_IDENTIFIER");
  }
  if (!input.securityCredential.trim() || input.securityCredential.length > 2048) {
    throw new Error("INVALID_UNITEL_SECURITY_CREDENTIAL");
  }
  if (!/^\d{3,12}$/.test(input.merchantShortCode)) {
    throw new Error("INVALID_UNITEL_MERCHANT_SHORT_CODE");
  }
  if (!/^\d{3,12}$/.test(input.receiverShortCode)) {
    throw new Error("INVALID_UNITEL_RECEIVER_SHORT_CODE");
  }
  if (!input.posDeviceId.trim() || input.posDeviceId.length > 80) {
    throw new Error("INVALID_UNITEL_POS_DEVICE_ID");
  }
  if (!input.remark.trim() || input.remark.length > 180) {
    throw new Error("INVALID_UNITEL_REMARK");
  }

  const amount = normalizePaymentAmount(input.amount);
  const callback = assertHttpsUrl(input.callbackUrl, "UNITEL_CALLBACK_URL_MUST_USE_HTTPS");
  const customerMsisdn = normalizeAngolaUnitelMsisdn(input.customerMsisdn);

  return {
    BuyGoodRec: {
      Timestamp: input.timestamp,
      OriginatorConversationID: input.originatorConversationId,
      IdentityRec: {
        Initiator: {
          IdentifierType: 12,
          Identifier: input.operatorIdentifier.trim(),
          SecurityCredential: input.securityCredential,
          ShortCode: input.merchantShortCode,
        },
        PrimaryParty: {
          IdentifierType: 1,
          Identifier: customerMsisdn,
        },
        ReceiverParty: {
          IdentifierType: 4,
          Identifier: input.receiverShortCode,
        },
      },
      TransactionRequest: {
        Parameters: {
          Amount: amount,
          Currency: "AOA",
        },
      },
      ReferenceData: {
        ReferenceItem: [
          { Key: "POSDeviceID", Value: input.posDeviceId.trim() },
          { Key: "Callback", Value: callback.toString() },
        ],
      },
      Remark: input.remark.trim(),
    },
  };
}

export function buildUnitelBuyGoodsUrl(baseUrl = "https://apigateway.unitel.co.ao:8343"): string {
  const base = assertHttpsUrl(baseUrl, "UNITEL_API_BASE_URL_MUST_USE_HTTPS");
  return `${base.origin}/v2/partners/1.0.0/buyGoods_async`;
}

export function buildUnitelQueryTransactionStatusUrl(
  baseUrl = "https://apigateway.unitel.co.ao:8343",
): string {
  const base = assertHttpsUrl(baseUrl, "UNITEL_API_BASE_URL_MUST_USE_HTTPS");
  return `${base.origin}/v2/partners/1.0.0/queryTransactionStatus_sync`;
}

export function buildUnitelQueryTransactionStatusRequest(input: {
  originatorConversationId: string;
  timestamp: string;
  operatorIdentifier: string;
  securityCredential: string;
  merchantShortCode: string;
  originalConversationId: string;
  remark: string;
}) {
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(input.originatorConversationId)
    || !/^[A-Za-z0-9_-]{8,100}$/.test(input.originalConversationId)) {
    throw new Error("INVALID_ORIGINATOR_CONVERSATION_ID");
  }
  if (!/^\d{14}$/.test(input.timestamp)) throw new Error("INVALID_UNITEL_TIMESTAMP");
  if (!input.operatorIdentifier.trim() || !input.securityCredential.trim()
    || !/^\d{3,12}$/.test(input.merchantShortCode)
    || !input.remark.trim() || input.remark.length > 180) {
    throw new Error("INVALID_UNITEL_QUERY_STATUS_CONFIGURATION");
  }
  return {
    QueryTransactionStatus: {
      Timestamp: input.timestamp,
      OriginatorConversationID: input.originatorConversationId,
      IdentityRec: {
        Initiator: {
          IdentifierType: 12,
          Identifier: input.operatorIdentifier.trim(),
          SecurityCredential: input.securityCredential,
          ShortCode: input.merchantShortCode,
        },
      },
      QueryTransactionStatusRequest: {
        OriginalConversationID: input.originalConversationId,
      },
      Remark: input.remark.trim(),
    },
  };
}

/** ResponseCode=0 means accepted, never settled. */
export function parseUnitelBuyGoodsAcceptance(
  payload: unknown,
  expectedOriginatorConversationId: string,
): UnitelBuyGoodsAcceptance {
  const root = payload && typeof payload === "object"
    ? payload as Record<string, unknown>
    : {};
  const response = root.Response && typeof root.Response === "object"
    ? root.Response as Record<string, unknown>
    : {};
  const originator = cleanText(response.OriginatorConversationID, 100) ?? "";
  const responseCode = cleanText(response.ResponseCode, 80);
  const matches = originator === expectedOriginatorConversationId;

  let outcome: UnitelBuyGoodsOutcome = "reconciliation_required";
  if (matches && responseCode === "0") outcome = "accepted_pending";
  else if (matches && responseCode !== null) outcome = "failed";

  return {
    outcome,
    originatorConversationId: originator,
    conversationId: cleanText(response.ConversationID, 160),
    responseCode,
    responseDescription: cleanText(response.ResponseDesc, 500),
    serviceStatus: cleanText(response.ServiceStatus, 80),
  };
}

/** Parse both documented callback shapes; callback data alone never settles funds. */
export function parseUnitelBuyGoodsCallback(payload: unknown): UnitelBuyGoodsCallback {
  const root = payload && typeof payload === "object"
    ? payload as Record<string, unknown>
    : {};
  const candidate = root.ResultBuyGoods && typeof root.ResultBuyGoods === "object"
    ? root.ResultBuyGoods as Record<string, unknown>
    : root.Result && typeof root.Result === "object"
    ? root.Result as Record<string, unknown>
    : {};

  const transactionResult = candidate.TransactionResult && typeof candidate.TransactionResult === "object"
    ? candidate.TransactionResult as Record<string, unknown>
    : {};

  return {
    originatorConversationId: cleanText(candidate.OriginatorConversationID, 100) ?? "",
    conversationId: cleanText(candidate.ConversationID, 160),
    resultType: cleanText(candidate.ResultType, 80),
    resultCode: cleanText(candidate.ResultCode, 80),
    resultDescription: cleanText(candidate.ResultDesc, 500),
    transactionId: cleanText(transactionResult.TransactionID ?? candidate.TransactionID, 160),
  };
}

/** Only an authenticated QueryTransactionStatus result can confirm payment. */
export function parseUnitelQueryTransactionStatus(payload: unknown): UnitelTransactionStatus {
  const root = payload && typeof payload === "object"
    ? payload as Record<string, unknown>
    : {};
  const result = root.QueryTransStatusRs && typeof root.QueryTransStatusRs === "object"
    ? root.QueryTransStatusRs as Record<string, unknown>
    : root.QueryTransactionStatusResult && typeof root.QueryTransactionStatusResult === "object"
    ? root.QueryTransactionStatusResult as Record<string, unknown>
    : {};
  const transaction = result.Transaction && typeof result.Transaction === "object"
    ? result.Transaction as Record<string, unknown>
    : {};
  const resultCode = cleanText(result.ResultCode, 80);
  const transactionStatus = cleanText(transaction.TransactionStatus, 80);
  let outcome: UnitelBuyGoodsOutcome = "reconciliation_required";
  if (resultCode === "0" && transactionStatus?.toLowerCase() === "completed") {
    outcome = "succeeded";
  } else if (resultCode !== null && resultCode !== "0") {
    outcome = "failed";
  }

  return {
    outcome,
    resultCode,
    resultDescription: cleanText(result.ResultDesc, 500),
    transactionStatus,
    receiptNumber: cleanText(transaction.ReceiptNumber, 160),
  };
}

export function unitelBuyGoodsTransportFailureOutcome(): UnitelBuyGoodsOutcome {
  return "reconciliation_required";
}

let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

/** OAuth 2.0 as documented; token URL and grant credentials must be configured by Unitel. */
export async function getUnitelAccessToken(
  config: UnitelOAuthConfig,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<string> {
  const tokenUrl = assertHttpsUrl(config.tokenUrl, "UNITEL_OAUTH_TOKEN_URL_MUST_USE_HTTPS");
  if (!config.consumerKey.trim() || !config.consumerSecret.trim()) {
    throw new Error("UNITEL_OAUTH_CLIENT_CREDENTIALS_REQUIRED");
  }
  if (cachedAccessToken && cachedTokenExpiresAt - 60_000 > now) return cachedAccessToken;

  const form = new URLSearchParams({ grant_type: config.grantType });
  if (config.grantType === "password") {
    if (!config.username?.trim() || !config.password) {
      throw new Error("UNITEL_OAUTH_PASSWORD_GRANT_CREDENTIALS_REQUIRED");
    }
    form.set("username", config.username);
    form.set("password", config.password);
  }

  const authorization = btoa(`${config.consumerKey}:${config.consumerSecret}`);
  const response = await fetcher(tokenUrl.toString(), {
    method: "POST",
    headers: {
      Authorization: `Basic ${authorization}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });
  if (!response.ok) throw new Error("UNITEL_OAUTH_TOKEN_REQUEST_FAILED");

  const payload = await response.json() as Record<string, unknown>;
  const accessToken = cleanText(payload.access_token, 8192);
  const expiresIn = Number(payload.expires_in ?? 3600);
  if (!accessToken || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new Error("UNITEL_OAUTH_TOKEN_RESPONSE_INVALID");
  }
  cachedAccessToken = accessToken;
  cachedTokenExpiresAt = now + expiresIn * 1000;
  return accessToken;
}

export function resetUnitelOAuthTokenCacheForTests(): void {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
}
