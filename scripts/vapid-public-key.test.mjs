import test from "node:test";
import assert from "node:assert/strict";
import { validateVapidPublicKey } from "./vapid-public-key.mjs";

// Public P-256 generator point used only as a deterministic build-test fixture.
// It is not the AgriLink production key and must never be configured in Vercel.
const VALID_TEST_PUBLIC_KEY =
  "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU";

test("accepts a canonical uncompressed P-256 public key", () => {
  assert.equal(validateVapidPublicKey(VALID_TEST_PUBLIC_KEY), true);
});

test("rejects a missing key", () => {
  assert.throws(() => validateVapidPublicKey(undefined), /ausente/);
  assert.throws(() => validateVapidPublicKey(""), /ausente/);
});

test("rejects surrounding whitespace", () => {
  assert.throws(() => validateVapidPublicKey(` ${VALID_TEST_PUBLIC_KEY}`), /espaços/);
});

test("rejects non-base64url characters", () => {
  assert.throws(() => validateVapidPublicKey("not a key!"), /base64url válido/);
});

test("rejects a key with the wrong decoded length", () => {
  const wrongLength = Buffer.alloc(64, 1).toString("base64url");
  assert.throws(() => validateVapidPublicKey(wrongLength), /65 bytes/);
});

test("rejects a compressed or incorrectly prefixed point", () => {
  const wrongPrefix = Buffer.alloc(65, 1);
  wrongPrefix[0] = 0x02;
  assert.throws(
    () => validateVapidPublicKey(wrongPrefix.toString("base64url")),
    /prefixo 0x04/,
  );
});

test("rejects non-canonical base64url encodings", () => {
  assert.throws(
    () => validateVapidPublicKey(`${VALID_TEST_PUBLIC_KEY}=`),
    /base64url válido/,
  );
});
