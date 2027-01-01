import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { corsHeaders } from "../_shared/http.ts";
import {
  inspectProductImage,
  markDuplicateProductImages,
  type ProductImageInspection,
} from "../_shared/product-image-integrity.ts";

const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT_WINDOW_SECONDS = 15 * 60;
const USER_MAX_REQUESTS = 5;

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

const UUID_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  try {
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
      return json({ error: "Pedido demasiado grande." }, 413);
    }
    let body: unknown;
    try { body = JSON.parse(rawBody); } catch { return json({ error: "JSON inválido." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Pedido inválido." }, 400);
    }

    const paths = (body as Record<string, unknown>).paths;
    if (!Array.isArray(paths) || paths.length < 3 || paths.length > 10 ||
        paths.some((path) => typeof path !== "string")) {
      return json({ error: "Indique entre 3 e 10 caminhos de imagem válidos." }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return json({ error: "Serviço temporariamente indisponível." }, 503);

    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Inicie sessão para validar as imagens." }, 401);

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    const user = authData.user;
    if (authError || !user?.id) return json({ error: "Sessão inválida ou expirada." }, 401);

    const actorHash = await sha256(`product-image-preflight:${user.id}`);
    const { data: rateAllowed, error: rateError } = await admin.rpc("consume_api_rate_limit", {
      p_bucket_key: `product-image-preflight:user:${actorHash}`,
      p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
      p_max_requests: USER_MAX_REQUESTS,
    });
    if (rateError) throw new Error("Não foi possível validar o limite de pedidos.");
    if (rateAllowed !== true) return json({ error: "Atingiu o limite de verificações. Tente novamente mais tarde." }, 429);

    const uniquePaths = [...new Set(paths as string[])];
    if (uniquePaths.length !== paths.length) {
      return json({ error: "A lista contém caminhos repetidos." }, 422);
    }
    const ownerPrefix = user.id + "/";
    for (const path of uniquePaths) {
      if (!path.startsWith(ownerPrefix) || !UUID_FILE_RE.test(path.slice(ownerPrefix.length))) {
        return json({ error: "Só pode validar imagens enviadas pela sua própria conta." }, 403);
      }
    }

    const inspected = await Promise.all(uniquePaths.map(async (path): Promise<ProductImageInspection> => {
      const { data } = admin.storage.from("product-photos").getPublicUrl(path);
      const response = await fetch(data.publicUrl, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) return { ok: false, path, code: "IMAGE_DOWNLOAD_FAILED" };
      const declaredLength = Number(response.headers.get("content-length") || 0);
      if (declaredLength > 10 * 1024 * 1024) return { ok: false, path, code: "FILE_TOO_LARGE" };
      const bytes = new Uint8Array(await response.arrayBuffer());
      return await inspectProductImage(path, bytes);
    }));

    const results = markDuplicateProductImages(inspected);
    const requestId = crypto.randomUUID();
    const auditRows = results.map((result) => result.ok
      ? {
          request_id: requestId,
          owner_id: user.id,
          storage_path: result.path,
          integrity_status: "passed",
          image_format: result.format,
          width: result.width,
          height: result.height,
          byte_length: result.byte_length,
          sha256: result.sha256,
          semantic_status: "not_evaluated",
        }
      : {
          request_id: requestId,
          owner_id: user.id,
          storage_path: result.path,
          integrity_status: "failed",
          failure_code: result.code,
          semantic_status: "not_evaluated",
        });
    const { error: auditError } = await admin
      .from("product_image_preflight_audits")
      .insert(auditRows);
    if (auditError) {
      console.error("Product image preflight audit persistence failed", auditError.code);
      throw new Error("Não foi possível guardar a evidência da validação.");
    }

    const failed = results.filter((result) => !result.ok);
    if (failed.length) {
      return json({
        integrity_status: "failed",
        semantic_status: "not_evaluated",
        audit_request_id: requestId,
        images: results,
        errors: failed.map((result) => ({ path: result.path, code: result.code })),
      }, 422);
    }

    return json({
      integrity_status: "passed",
      semantic_status: "not_evaluated",
      audit_request_id: requestId,
      image_count: results.length,
      images: results,
      note: "A validação confirma assinatura, extensão, cabeçalho, dimensões, tamanho e duplicação exacta. Não determina se a imagem representa um produto agrícola.",
    });
  } catch (error) {
    console.error("Falha na pré-análise das imagens:", error);
    return json({ error: "Não foi possível validar as imagens. Tente novamente." }, 500);
  }
});
