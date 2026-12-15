import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { jsonResponse } from "../_shared/http.ts";

type CleanupJob = {
  queue_id: string;
  bucket_id: string;
  object_paths: string[];
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const CHAT_OBJECT_PATH = new RegExp(`^${UUID}/${UUID}/${UUID}$`);

function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!url || !serviceKey) return jsonResponse({ error: "Cleanup service unavailable." }, 500);

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: expectedSecret, error: secretError } = await admin.rpc("get_chat_cleanup_cron_secret_service");
  if (secretError || typeof expectedSecret !== "string" || expectedSecret.length < 32) {
    console.error("Scheduled chat cleanup secret is unavailable:", secretError?.message ?? "not configured");
    return jsonResponse({ error: "Cleanup worker is not configured." }, 503);
  }
  const suppliedSecret = request.headers.get("x-chat-cleanup-secret") ?? "";
  if (!constantTimeEqual(suppliedSecret, expectedSecret)) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }
  const { data: jobs, error: claimError } = await admin.rpc("claim_chat_attachment_deletions_service");
  if (claimError) {
    console.error("Scheduled chat cleanup claim failed:", claimError.message);
    return jsonResponse({ error: "Could not claim cleanup jobs." }, 500);
  }

  let processed = 0;
  let failed = 0;
  for (const job of (jobs ?? []) as CleanupJob[]) {
    try {
      if (
        job.bucket_id !== "chat-files" ||
        !Array.isArray(job.object_paths) ||
        job.object_paths.length > 20 ||
        job.object_paths.some((path) => typeof path !== "string" || path.length > 512 || !CHAT_OBJECT_PATH.test(path))
      ) throw new Error("Invalid queued attachment reference");

      if (job.object_paths.length) {
        const { error } = await admin.storage.from("chat-files").remove(job.object_paths);
        if (error) throw error;
      }

      const { data, error } = await admin.rpc("complete_chat_attachment_deletion_service", {
        p_queue_id: job.queue_id,
      });
      if (error || data !== true) throw new Error("Could not complete cleanup job");
      processed += 1;
    } catch (error) {
      failed += 1;
      const reason = error instanceof Error && error.message === "Invalid queued attachment reference"
        ? error.message
        : "Storage cleanup failed";
      const { error: failError } = await admin.rpc("fail_chat_attachment_deletion_service", {
        p_queue_id: job.queue_id,
        p_error: reason,
      });
      if (failError) console.error("Could not reschedule cleanup job:", failError.message);
    }
  }

  const { count, error: countError } = await admin
    .from("chat_attachment_deletion_queue")
    .select("id", { count: "exact", head: true })
    .neq("status", "completed");
  if (countError) {
    console.error("Could not count outstanding cleanup jobs:", countError.message);
    return jsonResponse({ processed, failed, pending: true });
  }
  return jsonResponse({ processed, failed, pending: (count ?? 0) > 0 });
});
