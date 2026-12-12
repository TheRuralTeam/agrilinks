export type PushFailureKind = "expired" | "retryable" | "permanent";
export type PushFailure = { kind: PushFailureKind; diagnostic: string };
type WebPushError = { statusCode?: number; code?: string; body?: unknown };

function safeProviderCodes(body: unknown): string[] {
  let parsed = body;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); } catch { return []; }
  }
  if (!parsed || typeof parsed !== "object") return [];
  const root = parsed as Record<string, unknown>;
  const providerError = root.error;
  if (!providerError || typeof providerError !== "object") return [];
  const errorObject = providerError as Record<string, unknown>;
  const codes: string[] = [];
  if (typeof errorObject.status === "string") codes.push(errorObject.status);
  if (Array.isArray(errorObject.details)) {
    for (const detail of errorObject.details) {
      if (!detail || typeof detail !== "object") continue;
      const code = (detail as Record<string, unknown>).errorCode;
      if (typeof code === "string") codes.push(code);
    }
  }
  return [...new Set(codes)]
    .map((value) => value.toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 48))
    .filter(Boolean)
    .slice(0, 3);
}

export function classifyPushFailure(error: unknown): PushFailure {
  const e = (error ?? {}) as WebPushError;
  const status = Number.isInteger(e.statusCode) ? Number(e.statusCode) : null;
  const code = typeof e.code === "string" ? e.code.replace(/[^A-Z0-9_]/gi, "").slice(0, 40) : "";
  const providerCodes = safeProviderCodes(e.body);
  const providerSuffix = providerCodes.length ? ":" + providerCodes.join(":") : "";

  if (status === 404 || status === 410) return { kind: "expired", diagnostic: "HTTP_" + status + providerSuffix };
  if (status === 401 || status === 403 || status === 400 || status === 413) return { kind: "permanent", diagnostic: "HTTP_" + status + providerSuffix };
  if (status === 429 || status === null || status >= 500) return { kind: "retryable", diagnostic: status ? "HTTP_" + status + providerSuffix : "NETWORK_" + (code || "UNKNOWN") };
  return { kind: "permanent", diagnostic: status ? "HTTP_" + status + providerSuffix : "NETWORK_" + (code || "UNKNOWN") };
}