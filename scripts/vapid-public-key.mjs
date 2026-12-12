/**
 * Validate the public VAPID key before a production frontend build.
 *
 * A Web Push applicationServerKey is an uncompressed P-256 public point:
 * 65 decoded bytes, with 0x04 as the first byte, encoded as base64url.
 * This module never logs or returns the key material.
 */
export function validateVapidPublicKey(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("está ausente");
  }

  if (value !== value.trim()) {
    throw new Error("contém espaços no início ou no fim");
  }

  const key = value;
  if (!/^[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error("não está em base64url válido");
  }

  let decoded;
  try {
    decoded = Buffer.from(key, "base64url");
  } catch {
    throw new Error("não pôde ser descodificada");
  }

  if (decoded.toString("base64url") !== key) {
    throw new Error("não possui uma codificação base64url canónica");
  }

  if (decoded.length !== 65 || decoded[0] !== 0x04) {
    throw new Error("não tem o formato de chave pública P-256 não comprimida (65 bytes, prefixo 0x04)");
  }

  return true;
}
