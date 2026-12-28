import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import {
  buildUnitelQueryTransactionStatusRequest,
  buildUnitelQueryTransactionStatusUrl,
  createUnitelOriginatorConversationId,
  getUnitelAccessToken,
  parseUnitelQueryTransactionStatus,
  type UnitelOAuthConfig,
} from "../_shared/payments/unitelBuyGoods.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getKey(directNames: string[], collectionName: string): string | null {
  for (const name of directNames) {
    const value = Deno.env.get(name);
    if (value) return value;
  }
  try {
    const values = JSON.parse(Deno.env.get(collectionName) ?? "{}");
    return typeof values.default === "string" ? values.default : null;
  } catch {
    return null;
  }
}

function readConfig() {
  const tokenUrl = Deno.env.get("UNITEL_OAUTH_TOKEN_URL");
  const consumerKey = Deno.env.get("UNITEL_CONSUMER_KEY");
  const consumerSecret = Deno.env.get("UNITEL_CONSUMER_SECRET");
  const grantType = Deno.env.get("UNITEL_OAUTH_GRANT_TYPE");
  const operatorIdentifier = Deno.env.get("UNITEL_OPERATOR_IDENTIFIER");
  const securityCredential = Deno.env.get("UNITEL_SECURITY_CREDENTIAL");
  const merchantShortCode = Deno.env.get("UNITEL_SHORT_CODE");
  const baseUrl = Deno.env.get("UNITEL_BUYGOODS_BASE_URL");
  if (!tokenUrl || !consumerKey || !consumerSecret ||
      (grantType !== "client_credentials" && grantType !== "password") ||
      !operatorIdentifier || !securityCredential || !merchantShortCode || !baseUrl) return null;
  const oauth: UnitelOAuthConfig = {
    tokenUrl, consumerKey, consumerSecret, grantType,
    ...(grantType === "password" ? {
      username: Deno.env.get("UNITEL_OAUTH_USERNAME") ?? undefined,
      password: Deno.env.get("UNITEL_OAUTH_PASSWORD") ?? undefined,
    } : {}),
  };
  return { oauth, operatorIdentifier, securityCredential, merchantShortCode, baseUrl };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "METHOD_NOT_ALLOWED" });
  const token = /^Bearer\\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return json(401, { error: "AUTH_REQUIRED" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = getKey(["SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY"], "SUPABASE_PUBLISHABLE_KEYS");
  const serviceKey = getKey(["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY"], "SUPABASE_SECRET_KEYS");
  if (!supabaseUrl || !anonKey || !serviceKey) return json(503, { error: "SUPABASE_FUNCTION_CONFIGURATION_INCOMPLETE" });

  let body: { payment_intent_id?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > 4096) return json(413, { error: "REQUEST_TOO_LARGE" });
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "INVALID_JSON_BODY" });
  }
  const intentId = typeof body.payment_intent_id === "string" ? body.payment_intent_id : "";
  if (!UUID.test(intentId)) return json(400, { error: "INVALID_PAYMENT_INTENT_ID" });

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser(token);
  if (authError || !authData.user) return json(401, { error: "AUTH_REQUIRED" });

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: intent, error: intentError } = await admin.from("payment_intents")
    .select("id,user_id,amount,currency,status")
    .eq("id", intentId).eq("user_id", authData.user.id)
    .eq("provider_id", "unitel_money").maybeSingle();
  if (intentError || !intent) return json(404, { error: "PAYMENT_INTENT_NOT_FOUND" });

  const { data: attempt, error: attemptError } = await admin.from("payment_attempts")
    .select("id,provider_reference,request_payload,response_payload,status")
    .eq("payment_intent_id", intentId).eq("provider_id", "unitel_money")
    .eq("attempt_number", 1).maybeSingle();
  if (attemptError || !attempt) return json(404, { error: "PAYMENT_ATTEMPT_NOT_FOUND" });

  const responseData = attempt.response_payload && typeof attempt.response_payload === "object"
    ? attempt.response_payload as Record<string, unknown> : {};
  const requestData = attempt.request_payload && typeof attempt.request_payload === "object"
    ? attempt.request_payload as Record<string, unknown> : {};
  const callbackData = requestData.callback_signal && typeof requestData.callback_signal === "object"
    ? requestData.callback_signal as Record<string, unknown> : {};
  const originator = requestData.unitel_originator_conversation_id;
  const conversationId = [
    responseData.conversation_id,
    callbackData.conversation_id,
    attempt.provider_reference,
  ].find((value) => typeof value === "string" && !value.startsWith("AGL-")) as string | undefined;

  if (!conversationId) {
    return json(202, {
      status: "reconciliation_required",
      payment_intent_id: intentId,
      originator_conversation_id: typeof originator === "string" ? originator : null,
      unitel_transaction_status: null,
      receipt_number: null,
      message: "A Unitel ainda não forneceu um ConversationID utilizável. Não será repetida a cobrança.",
    });
  }

  const config = readConfig();
  if (!config) return json(503, { error: "UNITEL_BUYGOODS_NOT_CONFIGURED" });
  let endpoint: string;
  let accessToken: string;
  try {
    endpoint = buildUnitelQueryTransactionStatusUrl(config.baseUrl);
    accessToken = await getUnitelAccessToken(config.oauth);
  } catch {
    return json(503, { error: "UNITEL_STATUS_QUERY_CONFIGURATION_INVALID" });
  }

  const query = buildUnitelQueryTransactionStatusRequest({
    originatorConversationId: createUnitelOriginatorConversationId(),
    timestamp: new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14),
    operatorIdentifier: config.operatorIdentifier,
    securityCredential: config.securityCredential,
    merchantShortCode: config.merchantShortCode,
    originalConversationId: conversationId,
    remark: "Consulta de pagamento AgriLink",
  });

  let httpStatus: number | null = null;
  let payload: unknown;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(query),
        signal: controller.signal,
      });
      httpStatus = response.status;
      const raw = await response.text();
      if (raw.length > 32768) throw new Error("UNITEL_RESPONSE_TOO_LARGE");
      payload = JSON.parse(raw);
      if (!response.ok) throw new Error("UNITEL_STATUS_HTTP_ERROR");
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return json(202, {
      status: "reconciliation_required",
      payment_intent_id: intentId,
      originator_conversation_id: typeof originator === "string" ? originator : null,
      unitel_transaction_status: null,
      receipt_number: null,
      message: "A consulta não devolveu um resultado conclusivo. Tenta novamente a consulta, nunca a cobrança.",
      http_status: httpStatus,
    });
  }

  const result = parseUnitelQueryTransactionStatus(payload);
  const checkedAt = new Date().toISOString();
  if (attempt.status !== "succeeded") {
    const nextResponse = {
      ...responseData,
      unitel_status_query: {
        outcome: result.outcome,
        result_code: result.resultCode,
        result_description: result.resultDescription,
        transaction_status: result.transactionStatus,
        receipt_number: result.receiptNumber,
        original_conversation_id: conversationId,
        checked_at: checkedAt,
        http_status: httpStatus,
      },
    };
    const { error: updateError } = await admin.from("payment_attempts").update({
      status: result.outcome === "succeeded" ? "succeeded" : "processing",
      completed_at: result.outcome === "succeeded" ? checkedAt : null,
      response_payload: nextResponse,
      updated_at: checkedAt,
    }).eq("id", attempt.id);
    if (updateError) {
      return json(202, {
        status: "reconciliation_required",
        payment_intent_id: intentId,
        originator_conversation_id: typeof originator === "string" ? originator : null,
        unitel_transaction_status: result.transactionStatus,
        receipt_number: result.receiptNumber,
        message: "A Unitel respondeu, mas não foi possível guardar a consulta. Não repetir a cobrança.",
      });
    }
  }

  await admin.from("payment_intents").update({
    last_status_check_at: checkedAt,
    updated_at: checkedAt,
  }).eq("id", intentId).eq("user_id", authData.user.id);

  if (result.outcome === "succeeded" || attempt.status === "succeeded") {
    return json(200, {
      status: "awaiting_agrilink_reconciliation",
      payment_intent_id: intentId,
      originator_conversation_id: typeof originator === "string" ? originator : null,
      unitel_transaction_status: result.transactionStatus ?? "Completed",
      receipt_number: result.receiptNumber,
      amount: intent.amount,
      currency: intent.currency,
      message: "A Unitel reportou a transacção como concluída. A AgriLink ainda precisa de confirmar a reconciliação do crédito; os fundos permanecem bloqueados.",
    });
  }

  return json(202, {
    status: "processing",
    payment_intent_id: intentId,
    originator_conversation_id: typeof originator === "string" ? originator : null,
    unitel_transaction_status: result.transactionStatus,
    receipt_number: result.receiptNumber,
    message: "A Unitel ainda não confirmou a conclusão. O pagamento permanece pendente.",
  });
});
