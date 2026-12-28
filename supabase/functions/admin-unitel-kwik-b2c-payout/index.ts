import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import {
  buildUnitelKwikB2CRequest,
  buildUnitelKwikB2CUrl,
  createUnitelKwikOriginatorId,
  parseUnitelKwikB2CResult,
} from "../_shared/payouts/unitelKwikB2C.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const getServiceKey = (): string | null => {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    return typeof keys.default === "string" ? keys.default : null;
  } catch {
    return null;
  }
};

const timestamp = () => {
  const d = new Date();
  return [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, "0"),
    String(d.getUTCDate()).padStart(2, "0"),
    String(d.getUTCHours()).padStart(2, "0"),
    String(d.getUTCMinutes()).padStart(2, "0"),
    String(d.getUTCSeconds()).padStart(2, "0"),
  ].join("");
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Método não permitido." });

  const authorization = request.headers.get("Authorization") ?? "";
  const token = /^Bearer\s+(.+)$/i.exec(authorization)?.[1];
  if (!token) return json(401, { error: "Sessão administrativa obrigatória." });

  let body: { payout_id?: unknown };
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "Pedido JSON inválido." });
  }
  const payoutId = typeof body.payout_id === "string" ? body.payout_id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payoutId)) {
    return json(400, { error: "Identificador de repasse inválido." });
  }

  const baseUrl = Deno.env.get("UNITEL_KWIK_BASE_URL");
  const shortCode = Deno.env.get("UNITEL_KWIK_SHORT_CODE");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceKey = getServiceKey();

  // Do not reserve a payout or make a network request until Unitel supplies the
  // real environment URL and partner Short Code. No sample credentials are used.
  if (!baseUrl || !shortCode) {
    return json(503, {
      error: "UNITEL_KWIK_NOT_CONFIGURED",
      message: "Falta configurar a BASE_URL QAS e o Short Code oficial da AgriLink.",
    });
  }
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json(503, { error: "Configuração segura do Supabase incompleta." });
  }

  let endpoint: string;
  try {
    endpoint = buildUnitelKwikB2CUrl(baseUrl);
  } catch {
    return json(503, { error: "UNITEL_KWIK_BASE_URL_INVALID" });
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser();
  if (authError || !authData.user) return json(401, { error: "Sessão inválida ou expirada." });

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile, error: profileError } = await admin
    .from("users")
    .select("id,is_root_admin,is_super_root")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError || !profile) return json(403, { error: "Perfil administrativo não encontrado." });

  const { data: permissions, error: permissionError } = await admin
    .from("admin_permissions")
    .select("permission")
    .eq("user_id", authData.user.id);
  if (permissionError) return json(503, { error: "Não foi possível validar as permissões financeiras." });
  const canManagePayments = profile.is_root_admin === true ||
    profile.is_super_root === true ||
    (permissions ?? []).some((row) => row.permission === "manage_payments");
  if (!canManagePayments) return json(403, { error: "É necessária a permissão manage_payments." });

  const originatorConversationId = createUnitelKwikOriginatorId();
  const { data: reservationRows, error: reserveError } = await admin.rpc(
    "reserve_unitel_kwik_b2c_payout",
    {
      p_payout_id: payoutId,
      p_originator_conversation_id: originatorConversationId,
      p_actor_id: authData.user.id,
    },
  );
  if (reserveError || !Array.isArray(reservationRows) || reservationRows.length !== 1) {
    return json(409, {
      error: reserveError?.message ?? "PAYOUT_RESERVATION_FAILED",
      message: "O repasse não está elegível ou já possui uma tentativa registada.",
    });
  }

  const reserved = reservationRows[0] as {
    payout_id: string;
    originator_conversation_id: string;
    amount: string;
    iban: string;
  };

  let payload: ReturnType<typeof buildUnitelKwikB2CRequest>;
  try {
    payload = buildUnitelKwikB2CRequest({
      originatorConversationId: reserved.originator_conversation_id,
      timestamp: timestamp(),
      shortCode,
      amount: reserved.amount,
      iban: reserved.iban,
    });
  } catch (error) {
    // Reservation is already durable. Never silently reset it for an automatic retry.
    await admin.rpc("record_unitel_kwik_b2c_result", {
      p_originator_conversation_id: originatorConversationId,
      p_http_status: null,
      p_conversation_id: null,
      p_result_type: null,
      p_result_code: "LOCAL_VALIDATION_ERROR",
      p_result_description: error instanceof Error ? error.message : "Local validation failed",
      p_transaction_id: null,
      p_receiver_iban_last4: null,
      p_receiver_name: null,
      p_debtor_iban_last4: null,
      p_response_matches: false,
    });
    return json(202, {
      status: "reconciliation_required",
      originator_conversation_id: originatorConversationId,
      message: "A reserva foi criada, mas a validação local impediu o envio. É necessária revisão administrativa.",
    });
  }

  let httpStatus: number | null = null;
  let responsePayload: unknown = null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      httpStatus = response.status;
      const responseText = await response.text();
      if (responseText.length > 32768) throw new Error("UNITEL_RESPONSE_TOO_LARGE");
      responsePayload = JSON.parse(responseText);
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    await admin.rpc("record_unitel_kwik_b2c_result", {
      p_originator_conversation_id: originatorConversationId,
      p_http_status: httpStatus,
      p_conversation_id: null,
      p_result_type: null,
      p_result_code: null,
      p_result_description: "Sem resposta conclusiva da Unitel; confirmar estado antes de qualquer nova tentativa.",
      p_transaction_id: null,
      p_receiver_iban_last4: null,
      p_receiver_name: null,
      p_debtor_iban_last4: null,
      p_response_matches: false,
    });
    return json(202, {
      status: "reconciliation_required",
      originator_conversation_id: originatorConversationId,
      http_status: httpStatus,
      message: "Não foi possível obter uma resposta conclusiva. O repasse ficou em reconciliação e não será reenviado automaticamente.",
    });
  }

  const result = parseUnitelKwikB2CResult(responsePayload, originatorConversationId);
  const { data: recordedOutcome, error: recordError } = await admin.rpc(
    "record_unitel_kwik_b2c_result",
    {
      p_originator_conversation_id: originatorConversationId,
      p_http_status: httpStatus,
      p_conversation_id: result.conversationId,
      p_result_type: result.resultType,
      p_result_code: result.resultCode,
      p_result_description: result.resultDescription,
      p_transaction_id: result.transactionId,
      p_receiver_iban_last4: result.receiverIban,
      p_receiver_name: result.receiverName,
      p_debtor_iban_last4: result.debtorIban,
      p_response_matches: result.originatorConversationId === originatorConversationId,
    },
  );
  if (recordError) {
    return json(202, {
      status: "reconciliation_required",
      originator_conversation_id: originatorConversationId,
      message: "A resposta Unitel foi recebida, mas não foi possível persistir o resultado. Não repetir a transferência.",
    });
  }

  if (recordedOutcome !== "succeeded") {
    const statusCode = recordedOutcome === "failed" ? 422 : 202;
    return json(statusCode, {
      status: recordedOutcome,
      originator_conversation_id: originatorConversationId,
      conversation_id: result.conversationId,
      result_code: result.resultCode,
      result_description: result.resultDescription,
    });
  }

  const { error: finalizeError } = await admin.rpc("finalize_unitel_kwik_b2c_payout", {
    p_payout_id: payoutId,
    p_originator_conversation_id: originatorConversationId,
  });
  if (finalizeError) {
    return json(202, {
      status: "reconciliation_required",
      originator_conversation_id: originatorConversationId,
      conversation_id: result.conversationId,
      transaction_id: result.transactionId,
      result_code: result.resultCode,
      message: "A Unitel confirmou sucesso, mas a finalização financeira interna requer reconciliação. Não repetir a operação.",
    });
  }

  return json(200, {
    status: "paid",
    payout_id: payoutId,
    originator_conversation_id: originatorConversationId,
    conversation_id: result.conversationId,
    transaction_id: result.transactionId,
    result_code: result.resultCode,
    receiver_name: result.receiverName,
  });
});
