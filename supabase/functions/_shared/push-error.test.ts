import { assertEquals } from "jsr:@std/assert@1";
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
Deno.test("removes expired push subscriptions",()=>assertEquals(classifyPushFailure({statusCode:410}),{kind:"expired",diagnostic:"HTTP_410"}));
Deno.test("does not retry VAPID authorization failures",()=>assertEquals(classifyPushFailure({statusCode:403}),{kind:"permanent",diagnostic:"HTTP_403"}));
Deno.test("retries throttling and server errors",()=>assertEquals(classifyPushFailure({statusCode:429}),{kind:"retryable",diagnostic:"HTTP_429"}));
Deno.test("retries network failures",()=>assertEquals(classifyPushFailure({code:"ECONNRESET"}),{kind:"retryable",diagnostic:"NETWORK_ECONNRESET"}));
Deno.test("does not persist arbitrary provider messages",()=>assertEquals(classifyPushFailure({statusCode:500,message:"secret endpoint"}),{kind:"retryable",diagnostic:"HTTP_500"}));
