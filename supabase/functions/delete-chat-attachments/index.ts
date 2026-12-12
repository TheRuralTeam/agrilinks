import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { corsHeaders } from "../_shared/http.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const service = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: "Serviço de limpeza não configurado." }, 503);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Autenticação obrigatória." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  const accessToken = authorization.slice("Bearer ".length);
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !authData.user) return json({ error: "Sessão inválida." }, 401);
  const actorId = authData.user.id;

  try {
    const body = await req.json().catch(() => ({}));
    const requestedQueueId = typeof body?.queue_id === "string" ? body.queue_id : null;
    const retryPending = body?.retry_pending === true;
    if (!requestedQueueId && !retryPending) return json({ error: "Indica queue_id ou retry_pending." }, 400);

    let query = service.from("chat_attachment_deletion_queue")
      .select("id,message_id,conversation_id,requested_by,object_paths,bucket_id,status")
      .in("status", ["pending", "failed", "processing"])
      .order("created_at", { ascending: true })
      .limit(20);
    if (requestedQueueId) query = query.eq("id", requestedQueueId);
    
    const { data: queueItems, error: queueError } = await query;
    if (queueError) throw queueError;

    let completed = 0;
    let pending = 0;
    let skipped = 0;
    for (const item of queueItems ?? []) {
      const { data: message, error: messageError } = await service
        .from("messages")
        .select("sender_id,receiver_id,deleted_for_everyone_at")
        .eq("id", item.message_id)
        .maybeSingle();
      if (messageError) throw messageError;
      if (
        !message ||
        !message.deleted_for_everyone_at ||
        (message.sender_id !== actorId && message.receiver_id !== actorId)
      ) {
        skipped += 1;
        continue;
      }

      const { data: claimed, error: claimError } = await service.rpc("claim_chat_attachment_deletion", {
        p_queue_id: item.id,
      });
      if (claimError) throw claimError;
      const claim = Array.isArray(claimed) ? claimed[0] : null;
      if (!claim) {
        pending += 1;
        continue;
      }

      try {
        const paths = Array.isArray(claim.object_paths) ? claim.object_paths.filter((path: unknown): path is string => typeof path === "string") : [];
        if (paths.length > 0) {
          const { error: removeError } = await service.storage.from("chat-files").remove(paths);
          if (removeError) throw removeError;
        }
        const { data: marked, error: completeError } = await service.rpc("complete_chat_attachment_deletion", {
          p_queue_id: item.id,
        });
        if (completeError) throw completeError;
        if (marked !== true) throw new Error("Não foi possível confirmar a conclusão da limpeza.");
        completed += 1;
      } catch (cleanupError) {
        const reason = cleanupError instanceof Error ? cleanupError.message : "Falha ao remover objeto do Storage.";
        await service.rpc("fail_chat_attachment_deletion", {
          p_queue_id: item.id,
          p_error: reason.slice(0, 500),
        });
        pending += 1;
      }
    }

    return json({
      success: true,
      completed,
      pending,
      skipped,
      message: pending > 0 ? "A mensagem já foi removida para todos; alguns objetos continuam na fila segura de limpeza." : "Limpeza concluída.",
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Falha ao processar limpeza de anexos." }, 500);
  }
});
