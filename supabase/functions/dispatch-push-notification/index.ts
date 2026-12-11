import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { corsHeaders } from "../_shared/http.ts";

const webpush = await import("npm:web-push@3.6.7").then((m) => m.default);

const supabase = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { autoRefreshToken: false, persistSession: false } },
);

type WebPushError = { statusCode?: number; code?: string };

function classifyPushFailure(error: unknown): { kind: "expired" | "retryable" | "permanent"; diagnostic: string } {
  const e = (error ?? {}) as WebPushError;
  const status = Number.isInteger(e.statusCode) ? Number(e.statusCode) : null;
  const code = typeof e.code === "string" ? e.code.replace(/[^A-Z0-9_]/gi, "").slice(0, 40) : "";
  if (status === 404 || status === 410) return { kind: "expired", diagnostic: `HTTP_${status}` };
  if (status === 401 || status === 403) return { kind: "permanent", diagnostic: `HTTP_${status}` };
  if (status === 400 || status === 413) return { kind: "permanent", diagnostic: `HTTP_${status}` };
  if (status === 429 || status === null || status >= 500) return { kind: "retryable", diagnostic: status ? `HTTP_${status}` : `NETWORK_${code || "UNKNOWN"}` };
  return { kind: "permanent", diagnostic: status ? `HTTP_${status}` : `NETWORK_${code || "UNKNOWN"}` };
}

function resolveNotificationPath(type: string, metadata: Record<string, unknown> | null): string {
  const data = metadata ?? {};
  const explicit = data.path;
  if (typeof explicit === "string" && explicit.startsWith("/") && !explicit.startsWith("//") && !explicit.includes("\\")) {
    try {
      const parsed = new URL(explicit, "https://agrilink.ao");
      if (parsed.origin === "https://agrilink.ao") return parsed.pathname + parsed.search + parsed.hash;
    } catch { /* use the safe type-based fallback */ }
  }
  const getId = (...keys: string[]) => {
    for (const key of keys) {
      const value = data[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return null;
  };
  const normalizedType = type.toLowerCase();
  const conversationId = getId("conversation_id", "conversationId");
  if ((normalizedType === "message" || normalizedType === "chat") && conversationId) return `/messages/${encodeURIComponent(conversationId)}`;
  if (normalizedType === "message" || normalizedType === "chat") return "/listamensagens";
  if (normalizedType.startsWith("pre_order") || normalizedType.includes("order")) return "/perfil?tab=orders";
  if (normalizedType.includes("ficha")) return "/ficharecebimento";
  if (normalizedType === "product_approval") return "/admindashboard?tab=products";
  if (normalizedType === "verification_admin") return "/admindashboard?tab=users";
  if (normalizedType.includes("product")) return "/perfil?tab=products";
  if (normalizedType === "sourcing") return "/admindashboard?tab=sourcing";
  if (normalizedType.includes("sourcing")) return "/perfil?tab=sourcing";
  if (normalizedType === "contract") return "/contratos-futuros";
  if (normalizedType === "referral" || normalizedType.includes("agent")) return "/perfil?tab=referrals";
  if (normalizedType === "support") return "/suporte";
  return "/notificacoes";
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  let queueId: string | null = null;
  try {
    const body = await req.json();
    queueId = typeof body?.queue_id === "string" ? body.queue_id : null;
    const dispatchToken = typeof body?.dispatch_token === "string" ? body.dispatch_token : null;
    if (!queueId || !dispatchToken) return json({ error: "queue_id e dispatch_token são obrigatórios." }, 400);

    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    if (!vapidPublicKey || !vapidPrivateKey) {
      await supabase.rpc("fail_notification_push_queue", { p_id: queueId, p_error: "CONFIG_VAPID_MISSING", p_retry: false });
      return json({ error: "Serviço de notificações push não configurado." }, 503);
    }
    webpush.setVapidDetails("mailto:no-reply@agrilink.ao", vapidPublicKey, vapidPrivateKey);

    const { data: queue, error: queueError } = await supabase
      .from("notification_push_queue")
      .select("id,notification_id,dispatch_token,status,attempts,locked_at,delivery_started_at")
      .eq("id", queueId).eq("dispatch_token", dispatchToken).maybeSingle();
    if (queueError) throw queueError;
    if (!queue) return json({ error: "Fila de push não encontrada." }, 404);
    if (queue.status === "dispatched") return json({ success: true, duplicate: true });
    if (queue.status !== "processing") return json({ success: false, status: queue.status }, 409);

    const { data: started, error: startError } = await supabase.rpc("begin_notification_push_delivery", {
      p_id: queue.id, p_dispatch_token: dispatchToken,
    });
    if (startError) throw startError;
    if (started !== true) return json({ success: true, duplicate: true, reason: "delivery_already_claimed_or_lease_expired" });

    const { data: notification, error: notificationError } = await supabase
      .from("notifications")
      .select("id,user_id,type,title,message,metadata")
      .eq("id", queue.notification_id).maybeSingle();
    if (notificationError) throw notificationError;
    if (!notification) {
      await supabase.rpc("complete_notification_push_queue", { p_id: queue.id });
      return json({ success: true, skipped: "notification_missing" });
    }

    const { data: subscriptions, error: subError } = await supabase
      .from("push_subscriptions").select("id,endpoint,auth_key,p256dh_key").eq("user_id", notification.user_id);
    if (subError) throw subError;
    if (!subscriptions?.length) {
      await supabase.rpc("complete_notification_push_queue", { p_id: queue.id });
      return json({ success: true, sent: 0, reason: "no_subscriptions" });
    }

    const payload = JSON.stringify({
      title: notification.title || "Notificação AgriLink",
      body: notification.message || "Você tem uma nova notificação.",
      icon: "/favicon.ico",
      badge: "/favicon.ico",
      data: {
        ...(notification.metadata ?? {}),
        notification_id: notification.id,
        type: notification.type,
        path: resolveNotificationPath(notification.type, notification.metadata as Record<string, unknown> | null),
      },
      tag: `agrilink-${notification.id}`,
      renotify: false,
      requireInteraction: false,
      vibrate: [200, 100, 200],
      silent: false,
    });

    let successes = 0;
    const failures: Array<{ kind: "expired" | "retryable" | "permanent"; diagnostic: string }> = [];
    await Promise.all(subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { auth: sub.auth_key, p256dh: sub.p256dh_key } },
          payload,
        );
        successes += 1;
      } catch (error: unknown) {
        const failure = classifyPushFailure(error);
        failures.push(failure);
        if (failure.kind === "expired") {
          const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", sub.id);
          if (deleteError) console.error("push_subscription_cleanup_failed", deleteError.code ?? "DB_ERROR");
        }
      }
    }));

    if (successes > 0 || failures.every((failure) => failure.kind === "expired")) {
      const partial = failures.length > 0;
      if (partial) {
        await supabase.rpc("fail_notification_push_queue", {
          p_id: queue.id,
          p_error: failures.map((failure) => failure.diagnostic).join(","),
          p_retry: false,
        });
        // At least one endpoint received the notification; never retry the
        // whole notification and risk sending duplicates to successful endpoints.
        return json({ success: true, sent: successes, failed: failures.length, partial: true });
      }
      await supabase.rpc("complete_notification_push_queue", { p_id: queue.id });
      return json({ success: true, sent: successes, failed: 0 });
    }

    const retryable = failures.some((failure) => failure.kind === "retryable");
    const diagnostic = failures.map((failure) => failure.diagnostic).join(",").slice(0, 500);
    const { error: failError } = await supabase.rpc("fail_notification_push_queue", {
      p_id: queue.id, p_error: diagnostic || "PUSH_DELIVERY_FAILED", p_retry: retryable,
    });
    if (failError) throw failError;
    return json({ success: false, sent: 0, failed: failures.length, retry_scheduled: retryable }, retryable ? 502 : 422);
  } catch (error) {
    console.error("dispatch-push-notification_failed", error instanceof Error ? error.name : "UNKNOWN");
    if (queueId) {
      await supabase.rpc("fail_notification_push_queue", {
        p_id: queueId, p_error: "PUSH_HANDLER_INTERNAL_ERROR", p_retry: true,
      });
    }
    return json({ error: "Falha interna no envio de notificação." }, 500);
  }
});
