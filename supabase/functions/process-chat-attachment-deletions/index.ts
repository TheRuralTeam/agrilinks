import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { handleCors, jsonResponse } from "../_shared/http.ts";

type CleanupJob = {
  queue_id: string;
  bucket_id: string;
  object_paths: string[];
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const CHAT_OBJECT_PATH = new RegExp(`^${UUID}/${UUID}/${UUID}$`);

Deno.serve(async (request: Request): Promise<Response> => {
  const cors = handleCors(request);
  if (cors) return cors;

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Sessão obrigatória." }, 401);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!url || !anonKey || !serviceKey) {
    return jsonResponse({ error: "Serviço de limpeza indisponível." }, 500);
  }

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser();
  if (authError || !authData.user) {
    return jsonResponse({ error: "Sessão inválida ou expirada." }, 401);
  }

  const storageAdmin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: jobs, error: claimError } = await caller.rpc("claim_chat_attachment_deletions_for_participant");
  if (claimError) {
    console.error("Chat attachment cleanup claim failed:", claimError.message);
    return jsonResponse({ error: "Não foi possível obter a fila de limpeza." }, 500);
  }

  let processed = 0;
  let failed = 0;
  for (const rawJob of (jobs ?? []) as CleanupJob[]) {
    const job = rawJob;
    try {
      if (
        job.bucket_id !== "chat-files" ||
        !Array.isArray(job.object_paths) ||
        job.object_paths.length > 20 ||
        job.object_paths.some((path) => typeof path !== "string" || path.length > 512 || !CHAT_OBJECT_PATH.test(path))
      ) {
        throw new Error("Invalid queued attachment reference");
      }

      if (job.object_paths.length > 0) {
        const { error: removeError } = await storageAdmin.storage.from("chat-files").remove(job.object_paths);
        if (removeError) throw removeError;
      }

      const { data: completed, error: completeError } = await caller.rpc(
        "complete_chat_attachment_deletion_for_participant",
        { p_queue_id: job.queue_id },
      );
      if (completeError || completed !== true) {
        throw new Error("Could not confirm attachment cleanup");
      }
      processed += 1;
    } catch (error) {
      failed += 1;
      const safeReason = error instanceof Error && error.message === "Invalid queued attachment reference"
        ? "Invalid queued attachment reference"
        : "Storage cleanup failed";
      const { error: failError } = await caller.rpc(
        "fail_chat_attachment_deletion_for_participant",
        { p_queue_id: job.queue_id, p_error: safeReason },
      );
      if (failError) console.error("Could not return cleanup job to retry queue:", failError.message);
    }
  }

  const { data: remaining, error: remainingError } = await caller
    .from("chat_attachment_deletion_queue")
    .select("id")
    .neq("status", "completed")
    .limit(1);
  if (remainingError) {
    console.error("Could not inspect remaining cleanup jobs:", remainingError.message);
    return jsonResponse({ processed, failed, pending: true });
  }

  return jsonResponse({
    processed,
    failed,
    pending: failed > 0 || (remaining?.length ?? 0) > 0,
  });
});
