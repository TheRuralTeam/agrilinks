import { assertEquals } from "jsr:@std/assert@1";
import { classifyPushFailure } from "./push-error.ts";
Deno.test("removes expired push subscriptions", () => assertEquals(classifyPushFailure({statusCode:410}), {kind:"expired",diagnostic:"HTTP_410"}));
Deno.test("does not retry VAPID authorization failures", () => assertEquals(classifyPushFailure({statusCode:403}), {kind:"permanent",diagnostic:"HTTP_403"}));
Deno.test("retries throttling and server errors", () => {
  assertEquals(classifyPushFailure({statusCode:429}), {kind:"retryable",diagnostic:"HTTP_429"});
  assertEquals(classifyPushFailure({statusCode:503}), {kind:"retryable",diagnostic:"HTTP_503"});
});
Deno.test("retries network failures", () => assertEquals(classifyPushFailure({code:"ECONNRESET"}), {kind:"retryable",diagnostic:"NETWORK_ECONNRESET"}));
Deno.test("does not persist arbitrary provider messages", () => assertEquals(classifyPushFailure({statusCode:500,message:"secret endpoint"}), {kind:"retryable",diagnostic:"HTTP_500"}));
