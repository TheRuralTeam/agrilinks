import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import {
  buildUnitelBuyGoodsRequest,
  buildUnitelBuyGoodsUrl,
  createUnitelOriginatorConversationId,
  getUnitelAccessToken,
  normalizeAngolaUnitelMsisdn,
  parseUnitelBuyGoodsAcceptance,
  type UnitelOAuthConfig,
} from "../_shared/payments/unitelBuyGoods.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getPublishableKey(): string | null {
  const direct = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (direct) return direct;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    return typeof keys.default === "string" ? keys.default : null;
  } catch {
    return null;
  }
}

function getServiceKey(): string | null {
  const direct = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (direct) return direct;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    return typeof keys.default === "string" ? keys.default : null;
  } catch {
    return null;
  }
}

function readConfig(): {
  oauth: UnitelOAuthConfig;
  operatorIdentifier: string;
  securityCredential: string;
  merchantShortCode: string;
  receiverShortCode: string;
  posDeviceId: string;
  baseUrl: string;
  callbackUrl: string;
} | null {
  const tokenUrl = Deno.env.get("UNITEL_OAUTH_TOKEN_URL");
  const consumerKey = Deno.env.get("UNITEL_CONSUMER_KEY");
  const consumerSecret = Deno.env.get("UNITEL_CONSUMER_SECRET");
  const grantType = Deno.env.get("UNITEL_OAUTH_GRANT_TYPE");
  const operatorIdentifier = Deno.env.get("UNITEL_OPERATOR_IDENTIFIER");
  const securityCredential = Deno.env.get("UNITEL_SECURITY_CREDENTIAL");
  const merchantShortCode = Deno.env.get("UNITEL_SHORT_CODE");
  const receiverShortCode = Deno.env.get("UNITEL_RECEIVER_SHORT_CODE");
  const posDeviceId = Deno.env.get("UNITEL_POS_DEVICE_ID");
  const baseUrl = Deno.env.get("UNITEL_BUYGOODS_BASE_URL");
  const callbackUrl = Deno.env.get("UNITEL_BUYGOODS_CALLBACK_URL");

  if (!tokenUrl || !consumerKey || !consumerSecret ||
      (grantType !== "client_credentials" && grantType !== "password") ||
      !operatorIdentifier || !securityCredential || !merchantShortCode ||
      !receiverShortCode || !posDeviceId || !baseUrl || !callbackUrl) return null;

  const oauth: UnitelOAuthConfig = {
    tokenUrl,
    consumerKey,
    consumerSecret,
    grantType,
    ...(grantType === "password" ? {
      username: Deno.env.get("UNITEL_OAUTH_USERNAME") ?? undefined,
      password: Deno.env.get("UNITEL_OAUTH_PASSWORD") ?? undefined,
    } : {}),
  };

  return {
    oauth,
    operatorIdentifier,
    securityCredential,
    merchantShortCode,
    receiverShortCode,
    posDeviceId,
    baseUrl,
    callbackUrl,
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "METHOD_NOT_ALLOWED" });

  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return json(401, { error: "AUTH_REQUIRED" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = getPublishableKey();
  const serviceKey = getServiceKey();
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json(503, { error: "SUPABASE_FUNCTION_CONFIGURATION_INCOMPLETE" });
  }

  const config = readConfig();
  if (!config) {
    return json(503, {
      error: "UNITEL_BUYGOODS_NOT_CONFIGURED",
      message: "Faltam parâmetros oficiais de autenticação, operador, Short Codes ou callback da Unitel.",
    });
  }

  let body: {
    pre_order_id?: unknown;
    recipient_id?: unknown;
    idempotency_key?: unknown;
    customer_msisdn?: unknown;
  };
  try {
    const raw = await request.text();
    if (raw.length > 8192) return json(413, { error: "REQUEST_TOO_LARGE" });
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "INVALID_JSON_BODY" });
  }

  const preOrderId = typeof body.pre_order_id === "string" ? body.pre_order_id : "";
  const recipientId = typeof body.recipient_id === "string" ? body.recipient_id : "";
  const idempotencyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
  const customerMsisdn = typeof body.customer_msisdn === "string" ? body.customer_msisdn : "";

  if (!UUID.test(preOrderId) || !UUID.test(recipientId) || !UUID.test(idempotencyKey)) {
    return json(400, { error: "INVALID_PAYMENT_IDENTIFIERS" });
  }

  let normalizedMsisdn: string;
  let endpoint: string;
  try {
    normalizedMsisdn = normalizeAngolaUnitelMsisdn(customerMsisdn);
    endpoint = buildUnitelBuyGoodsUrl(config.baseUrl);
    // Validate callback URL and all request fields before creating a durable intent.
    const callback = new URL(config.callbackUrl);
    if (callback.protocol !== "https:" || callback.username || callback.password) {
      throw new Error("INVALID_UNITEL_CALLBACK_URL");
    }
  } catch {
    return json(400, { error: "INVALID_UNITEL_PAYMENT_INPUT" });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) return json(401, { error: "AUTH_REQUIRED" });

  // Obtain OAuth before claiming an attempt. A token failure therefore cannot
  // leave a payment stuck in a state that looks as if Unitel was contacted.
  let accessToken: string;
  try {
    accessToken = await getUnitelAccessToken(config.oauth);
  } catch {
    return json(503, { error: "UNITEL_OAUTH_UNAVAILABLE" });
  }

  const { data: intentRows, error: intentError } = await userClient.rpc(
    "create_unitel_buy_goods_payment_intent",
    {
      p_pre_order_id: preOrderId,
      p_recipient_id: recipientId,
      p_idempotency_key: idempotencyKey,
    },
  );
  const intent = Array.isArray(intentRows) ? intentRows[0] : intentRows;
  if (intentError || !intent?.intent_id || !intent?.amount) {
    return json(409, {
      error: intentError?.message ?? "UNITEL_PAYMENT_INTENT_NOT_CREATED",
      message: "A compra ainda não está elegível ou falta um destinatário Unitel autorizado e activo.",
    });
  }

  const originatorConversationId = createUnitelOriginatorConversationId();
  let payload: ReturnType<typeof buildUnitelBuyGoodsRequest>;
  try {
    payload = buildUnitelBuyGoodsRequest({
      originatorConversationId,
      timestamp: new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14),
      operatorIdentifier: config.operatorIdentifier,
      securityCredential: config.securityCredential,
      merchantShortCode: config.merchantShortCode,
      customerMsisdn: normalizedMsisdn,
      receiverShortCode: config.receiverShortCode,
      amount: String(intent.amount),
      posDeviceId: config.posDeviceId,
      callbackUrl: config.callbackUrl,
    });
  } catch {
    return json(503, { error: "UNITEL_BUYGOODS_LOCAL_CONFIGURATION_INVALID" });
  }

  const { data: claimRows, error: claimError } = await userClient.rpc(
    "claim_unitel_buy_goods_attempt",
    {
      p_intent_id: intent.intent_id,
      p_originator_conversation_id: originatorConversationId,
      p_customer_msisdn_last4: normalizedMsisdn.slice(-4),
    },
  );
  const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  if (claimError || !claim) {
    return json(409, { error: claimError?.message ?? "UNITEL_ATTEMPT_CLAIM_FAILED" });
  }
  if (claim.claimed !== true) {
    return json(202, {
      status: "reconciliation_required",
      payment_intent_id: intent.intent_id,
      originator_conversation_id: claim.originator_conversation_id,
      message: "Esta tentativa já foi despachada ou reservada. Não será enviada novamente; é necessária consulta de estado.",
    });
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let providerHttpStatus: number | null = null;
  let responsePayload: unknown = null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      providerHttpStatus = response.status;
      const rawResponse = await response.text();
      if (rawResponse.length > 32768) throw new Error("UNITEL_RESPONSE_TOO_LARGE");
      responsePayload = JSON.parse(rawResponse);
      if (!response.ok) throw new Error("UNITEL_HTTP_ERROR");
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    await admin.from("payment_attempts").update({
      status: "processing",
      failure_code: "UNITEL_RESULT_AMBIGUOUS",
      failure_message: "Sem resposta conclusiva da Unitel; consultar o estado antes de qualquer nova tentativa.",
      response_payload: {
        outcome: "reconciliation_required",
        http_status: providerHttpStatus,
        checked_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    }).eq("payment_intent_id", intent.intent_id)
      .eq("provider_id", "unitel_money")
      .eq("attempt_number", 1);

    return json(202, {
      status: "reconciliation_required",
      payment_intent_id: intent.intent_id,
      originator_conversation_id: originatorConversationId,
      message: "A Unitel não devolveu uma resposta conclusiva. A tentativa foi bloqueada contra reenvio automático.",
    });
  }

  const acceptance = parseUnitelBuyGoodsAcceptance(responsePayload, originatorConversationId);
  const attemptStatus = acceptance.outcome === "accepted_pending"
    ? "pending"
    : acceptance.outcome === "failed"
    ? "failed"
    : "processing";
  const providerReference = acceptance.conversationId ?? originatorConversationId;

  const { error: attemptUpdateError } = await admin.from("payment_attempts").update({
    provider_reference: providerReference,
    status: attemptStatus,
    failure_code: acceptance.outcome === "failed" ? acceptance.responseCode : null,
    failure_message: acceptance.outcome === "failed" ? acceptance.responseDescription : null,
    response_payload: {
      outcome: acceptance.outcome,
      originator_conversation_id: acceptance.originatorConversationId,
      conversation_id: acceptance.conversationId,
      response_code: acceptance.responseCode,
      response_description: acceptance.responseDescription,
      service_status: acceptance.serviceStatus,
      http_status: providerHttpStatus,
      received_at: new Date().toISOString(),
    },
    updated_at: new Date().toISOString(),
  }).eq("payment_intent_id", intent.intent_id)
    .eq("provider_id", "unitel_money")
    .eq("attempt_number", 1)
    .eq("provider_reference", originatorConversationId);

  if (attemptUpdateError) {
    return json(202, {
      status: "reconciliation_required",
      payment_intent_id: intent.intent_id,
      originator_conversation_id: originatorConversationId,
      conversation_id: acceptance.conversationId,
      message: "A resposta Unitel foi recebida, mas não foi possível guardar a correlação. Não repetir a cobrança.",
    });
  }

  if (acceptance.outcome === "accepted_pending" && acceptance.conversationId) {
    await admin.from("payment_intents").update({
      provider_reference: acceptance.conversationId,
      updated_at: new Date().toISOString(),
    }).eq("id", intent.intent_id).eq("provider_id", "unitel_money");
  }

  return json(202, {
    status: acceptance.outcome,
    payment_intent_id: intent.intent_id,
    originator_conversation_id: originatorConversationId,
    conversation_id: acceptance.conversationId,
    amount: intent.amount,
    currency: intent.currency,
    message: acceptance.outcome === "accepted_pending"
      ? "Pedido aceite pela Unitel. A cobrança ainda não está confirmada; aguarda a consulta autenticada do estado."
      : acceptance.outcome === "failed"
      ? "A Unitel devolveu uma rejeição correlacionada. Consulta o motivo antes de qualquer nova tentativa."
      : "O resultado não é conclusivo. A tentativa permanece bloqueada para reconciliação.",
  });
});
