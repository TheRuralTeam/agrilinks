import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { parseUnitelBuyGoodsCallback } from "../_shared/payments/unitelBuyGoods.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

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

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "METHOD_NOT_ALLOWED" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = getServiceKey();
  if (!supabaseUrl || !serviceKey) return json(503, { error: "CALLBACK_STORAGE_UNAVAILABLE" });

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return json(400, { error: "INVALID_CALLBACK_BODY" });
  }
  if (raw.length === 0 || raw.length > 16384) return json(413, { error: "CALLBACK_BODY_SIZE_INVALID" });

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json(400, { error: "INVALID_CALLBACK_JSON" });
  }

  const callback = parseUnitelBuyGoodsCallback(payload);
  if (!/^AGL-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(callback.originatorConversationId)) {
    return json(400, { error: "INVALID_ORIGINATOR_CONVERSATION_ID" });
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: attempt, error: lookupError } = await admin
    .from("payment_attempts")
    .select("id,request_payload")
    .eq("provider_id", "unitel_money")
    .filter("request_payload->>unitel_originator_conversation_id", "eq", callback.originatorConversationId)
    .maybeSingle();

  if (lookupError) return json(503, { error: "CALLBACK_LOOKUP_FAILED" });
  if (!attempt) return json(202, { received: true, matched: false });

  const bodyHash = await sha256(raw);
  const previous = attempt.request_payload && typeof attempt.request_payload === "object"
    ? attempt.request_payload as Record<string, unknown>
    : {};
  const previousCallback = previous.callback_signal && typeof previous.callback_signal === "object"
    ? previous.callback_signal as Record<string, unknown>
    : {};

  if (previousCallback.body_sha256 === bodyHash) {
    return json(200, { received: true, duplicate: true });
  }

  // Unitel's partner document does not define a cryptographic callback signature.
  // This endpoint stores only a signal; settlement requires authenticated status query.
  const { error: updateError } = await admin.from("payment_attempts").update({
    request_payload: {
      ...previous,
      callback_signal: {
        originator_conversation_id: callback.originatorConversationId,
        conversation_id: callback.conversationId,
        result_type: callback.resultType,
        result_code: callback.resultCode,
        result_description: callback.resultDescription,
        transaction_id: callback.transactionId,
        body_sha256: bodyHash,
        received_at: new Date().toISOString(),
        trusted_for_settlement: false,
      },
      callback_signal_received_at: new Date().toISOString(),
    },
    updated_at: new Date().toISOString(),
  }).eq("id", attempt.id);

  if (updateError) return json(503, { error: "CALLBACK_PERSISTENCE_FAILED" });
  return json(200, { received: true, matched: true, settlement: "status_query_required" });
});
