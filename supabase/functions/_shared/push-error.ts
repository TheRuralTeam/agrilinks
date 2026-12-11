export type PushFailureKind = "expired" | "retryable" | "permanent";
export type PushFailure = { kind: PushFailureKind; diagnostic: string };
type WebPushError = { statusCode?: number; code?: string };
export function classifyPushFailure(error: unknown): PushFailure {
  const e = (error ?? {}) as WebPushError;
  const status = Number.isInteger(e.statusCode) ? Number(e.statusCode) : null;
  const code = typeof e.code === "string" ? e.code.replace(/[^A-Z0-9_]/gi, "").slice(0, 40) : "";
  if (status === 404 || status === 410) return { kind: "expired", diagnostic: "HTTP_" + status };
  if (status === 401 || status === 403 || status === 400 || status === 413) return { kind: "permanent", diagnostic: "HTTP_" + status };
  if (status === 429 || status === null || status >= 500) return { kind: "retryable", diagnostic: status ? "HTTP_" + status : "NETWORK_" + (code || "UNKNOWN") };
  return { kind: "permanent", diagnostic: status ? "HTTP_" + status : "NETWORK_" + (code || "UNKNOWN") };
}