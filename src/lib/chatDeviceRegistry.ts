import { supabase } from "@/integrations/supabase/client";

const DB_NAME = "agrilink-chat-devices-v2";
const STORE_NAME = "device-keys";
const DEVICE_ID_KEY = "agrilink.chat.device-id.v2";
const encoder = new TextEncoder();

export interface ChatDevicePublicKey {
  id: string;
  user_id: string;
  public_key: JsonWebKey;
  key_version: 2;
  key_fingerprint: string;
  device_label: string | null;
  created_at: string;
  last_seen_at: string;
  revoked_at: string | null;
}

interface StoredDeviceKeyPair {
  deviceId: string;
  userId: string;
  privateKey: CryptoKey;
  publicKey: JsonWebKey;
  fingerprint: string;
}

function getDeviceId(): string {
  const existing = localStorage.getItem(DEVICE_ID_KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(DEVICE_ID_KEY, id);
  return id;
}

function openDeviceKeyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Este dispositivo não disponibiliza armazenamento local seguro."));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "deviceId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Não foi possível abrir o cofre de chaves do dispositivo."));
  });
}

async function readLocalKeyPair(deviceId: string): Promise<StoredDeviceKeyPair | null> {
  const db = await openDeviceKeyDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(deviceId);
    request.onsuccess = () => {
      db.close();
      resolve((request.result as StoredDeviceKeyPair | undefined) ?? null);
    };
    request.onerror = () => {
      db.close();
      reject(request.error ?? new Error("Não foi possível ler a chave deste dispositivo."));
    };
  });
}

async function storeLocalKeyPair(pair: StoredDeviceKeyPair): Promise<void> {
  const db = await openDeviceKeyDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(pair);
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error ?? new Error("Não foi possível guardar a chave deste dispositivo."));
    };
    transaction.onabort = () => {
      db.close();
      reject(transaction.error ?? new Error("A gravação da chave deste dispositivo foi cancelada."));
    };
  });
}

async function fingerprintPublicKey(publicKey: JsonWebKey): Promise<string> {
  const canonical = JSON.stringify({
    crv: publicKey.crv,
    kty: publicKey.kty,
    x: publicKey.x,
    y: publicKey.y,
  });
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(canonical));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function database() {
  // The generated Supabase schema types are refreshed after the migration lands.
  return supabase as unknown as { from: (table: string) => any };
}

export async function ensureChatDevice(userId: string): Promise<StoredDeviceKeyPair> {
  if (!userId) throw new Error("Sessão inválida para registar este dispositivo.");
  if (!globalThis.crypto?.subtle || !crypto.randomUUID) {
    throw new Error("Este navegador não suporta a cifragem necessária para o chat multi-dispositivo.");
  }

  const deviceId = getDeviceId();
  let pair = await readLocalKeyPair(deviceId);
  if (pair && pair.userId !== userId) {
    throw new Error("O dispositivo já está associado a outra conta. Termine a sessão e utilize um perfil de navegador separado.");
  }

  if (!pair) {
    const generated = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits"],
    ) as CryptoKeyPair;
    const publicKey = await crypto.subtle.exportKey("jwk", generated.publicKey);
    const fingerprint = await fingerprintPublicKey(publicKey);
    pair = {
      deviceId,
      userId,
      privateKey: generated.privateKey,
      publicKey,
      fingerprint,
    };
    await storeLocalKeyPair(pair);
  }

  const now = new Date().toISOString();
  const { error } = await database().from("chat_devices").upsert({
    id: pair.deviceId,
    user_id: userId,
    public_key: pair.publicKey,
    key_version: 2,
    key_fingerprint: pair.fingerprint,
    device_label: "Este dispositivo",
    last_seen_at: now,
  }, { onConflict: "id" });

  if (error) {
    throw new Error("Não foi possível registar a chave pública deste dispositivo. A chave privada permaneceu apenas neste dispositivo.");
  }
  return pair;
}

export async function listChatDevices(userId: string): Promise<ChatDevicePublicKey[]> {
  const { data, error } = await database().from("chat_devices")
    .select("id,user_id,public_key,key_version,key_fingerprint,device_label,created_at,last_seen_at,revoked_at")
    .eq("user_id", userId)
    .order("last_seen_at", { ascending: false });
  if (error) throw new Error("Não foi possível consultar os dispositivos associados à conta.");
  return (data ?? []) as ChatDevicePublicKey[];
}

export async function listConversationChatDevices(userIds: string[]): Promise<ChatDevicePublicKey[]> {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const { data, error } = await database().from("chat_devices")
    .select("id,user_id,public_key,key_version,key_fingerprint,device_label,created_at,last_seen_at,revoked_at")
    .in("user_id", uniqueIds)
    .is("revoked_at", null);
  if (error) throw new Error("Não foi possível obter as chaves públicas dos dispositivos desta conversa.");
  return (data ?? []) as ChatDevicePublicKey[];
}

export async function revokeChatDevice(userId: string, deviceId: string): Promise<void> {
  const { error } = await database().from("chat_devices")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", deviceId)
    .eq("user_id", userId)
    .is("revoked_at", null);
  if (error) throw new Error("Não foi possível revogar este dispositivo.");
}

export async function getLocalChatDeviceId(): Promise<string> {
  return getDeviceId();
}
