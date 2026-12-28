import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return jsonResponse({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return jsonResponse({ error: "Secure proof access is not configured" }, 503);
  }

  let body: { payment_intent_id?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request body" }, 400);
  }
  const intentId = typeof body.payment_intent_id === "string" ? body.payment_intent_id : "";
  if (!UUID.test(intentId)) return jsonResponse({ error: "Invalid payment intent" }, 400);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await userClient.auth.getUser(token);
  if (authError || !auth.user) return jsonResponse({ error: "Authentication required" }, 401);

  const { data: rows, error: permissionError } = await userClient.rpc(
    "admin_get_marketplace_payment_proofs",
    { p_intent_ids: [intentId] },
  );
  if (permissionError) {
    console.warn("Admin proof authorization rejected:", permissionError.message);
    return jsonResponse({ error: "Payment proof access denied" }, 403);
  }
  const proof = Array.isArray(rows)
    ? rows.find((row: { payment_intent_id?: string }) => row.payment_intent_id === intentId)
    : null;
  if (!proof?.proof_path || !proof.submitted_at) {
    return jsonResponse({ error: "Submitted payment proof not found" }, 404);
  }

  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signed, error: signingError } = await serviceClient.storage
    .from("marketplace-payment-proofs")
    .createSignedUrl(proof.proof_path, 120, { download: false });
  if (signingError || !signed?.signedUrl) {
    console.error("Admin proof signing failed:", signingError?.message ?? "No signed URL returned");
    return jsonResponse({ error: "Payment proof temporarily unavailable" }, 503);
  }

  return jsonResponse({ payment_intent_id: intentId, signed_url: signed.signedUrl, expires_in: 120 });
});