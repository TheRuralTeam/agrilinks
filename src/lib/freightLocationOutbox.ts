import { supabase } from '../integrations/supabase/client';
import type { Json } from '../integrations/supabase/types';

export interface FreightLocationPayload {
  freight_load_id: string;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  speed_mps: number | null;
  heading_deg: number | null;
  recorded_at: string;
}

export interface QueuedFreightLocation extends FreightLocationPayload {
  sample_id: string;
}

export interface FreightLocationOutboxStore {
  enqueue(sample: QueuedFreightLocation): Promise<void>;
  list(freightLoadId: string): Promise<QueuedFreightLocation[]>;
  remove(sampleId: string): Promise<void>;
}

type EncryptedLocationPayload = Omit<FreightLocationPayload, 'freight_load_id'>;
type StoredSample = {
  id: string;
  freightLoadId: string;
  deviceId: string;
  sequence: number;
  capturedAt: string;
  iv: ArrayBuffer;
  ciphertext: ArrayBuffer;
};
type MetaRecord = { key: string; value: string | number | CryptoKey };

const DATABASE_NAME = 'agrilink-freight-location-outbox';
const DATABASE_VERSION = 2;
const STORE_NAME = 'samples'; // v1 plaintext store, retained only to safely flush queued legacy samples.
const ENCRYPTED_STORE_NAME = 'encrypted_samples';
const META_STORE_NAME = 'meta';
const BATCH_SIZE = 50;

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) {
    return Promise.reject(new Error('Este navegador não suporta armazenamento GPS offline protegido.'));
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const legacy = database.createObjectStore(STORE_NAME, { keyPath: 'sample_id' });
          legacy.createIndex('freight_load_id', 'freight_load_id', { unique: false });
        }
        if (!database.objectStoreNames.contains(ENCRYPTED_STORE_NAME)) {
          const encrypted = database.createObjectStore(ENCRYPTED_STORE_NAME, { keyPath: 'id' });
          encrypted.createIndex('by_load_sequence', ['freightLoadId', 'sequence'], { unique: true });
        }
        if (!database.objectStoreNames.contains(META_STORE_NAME)) {
          database.createObjectStore(META_STORE_NAME, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          databasePromise = null;
        };
        resolve(database);
      };

      request.onerror = () => {
        databasePromise = null;
        reject(request.error ?? new Error('Não foi possível abrir a fila GPS offline.'));
      };

      request.onblocked = () => {
        databasePromise = null;
        reject(new Error('A fila GPS está bloqueada por outra janela. Feche separadores antigos do AgriLink.'));
      };
    });
  }

  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Falha ao aceder à fila GPS offline.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('A operação da fila GPS foi cancelada.'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Falha na operação da fila GPS.'));
  });
}

/** Legacy plaintext queue retained for v1 samples; new samples use AES-GCM below. */
export const freightLocationOutbox: FreightLocationOutboxStore = {
  async enqueue(sample) {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(sample);
    await transactionDone(transaction);
  },

  async list(freightLoadId) {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).index('freight_load_id').getAll(freightLoadId);
    const completed = transactionDone(transaction);
    const samples = await requestResult(request) as QueuedFreightLocation[];
    await completed;
    return samples.sort((left, right) =>
      left.recorded_at.localeCompare(right.recorded_at) || left.sample_id.localeCompare(right.sample_id)
    );
  },

  async remove(sampleId) {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(sampleId);
    await transactionDone(transaction);
  },
};

export function createQueuedFreightLocation(
  location: FreightLocationPayload,
  sampleId: string = crypto.randomUUID()
): QueuedFreightLocation {
  if (!sampleId) throw new Error('A amostra GPS precisa de um identificador estável.');
  return { ...location, sample_id: sampleId };
}

/**
 * Flushes v1 samples sequentially. Each item is removed only after the existing
 * single-sample RPC acknowledges it, preserving data queued by older app versions.
 */
export async function flushFreightLocationOutbox(
  freightLoadId: string,
  store: FreightLocationOutboxStore,
  send: (sample: QueuedFreightLocation) => Promise<void>
): Promise<number> {
  const samples = await store.list(freightLoadId);
  let acknowledged = 0;

  for (const sample of samples) {
    try {
      await send(sample);
    } catch (cause) {
      const syncError = cause as Error & { code?: string };
      // Discard malformed legacy samples; never let one corrupt point block
      // the remaining queue for this load.
      if (syncError.code !== '22023') throw cause;
    }
    await store.remove(sample.sample_id);
    acknowledged += 1;
  }

  return acknowledged;
}

async function getOrCreateMeta<T extends string | number | CryptoKey>(
  key: string,
  create: () => Promise<T> | T
): Promise<T> {
  const database = await openDatabase();
  const readTransaction = database.transaction(META_STORE_NAME, 'readonly');
  const readCompleted = transactionDone(readTransaction);
  const existing = await requestResult(readTransaction.objectStore(META_STORE_NAME).get(key)) as MetaRecord | undefined;
  await readCompleted;
  if (existing) return existing.value as T;

  const value = await create();
  const writeTransaction = database.transaction(META_STORE_NAME, 'readwrite');
  writeTransaction.objectStore(META_STORE_NAME).add({ key, value } satisfies MetaRecord);
  try {
    await transactionDone(writeTransaction);
    return value;
  } catch {
    const retry = database.transaction(META_STORE_NAME, 'readonly');
    const retryCompleted = transactionDone(retry);
    const winner = await requestResult(retry.objectStore(META_STORE_NAME).get(key)) as MetaRecord | undefined;
    await retryCompleted;
    if (winner) return winner.value as T;
    throw new Error('Não foi possível inicializar a identidade segura do dispositivo.');
  }
}

async function getDeviceId(): Promise<string> {
  return getOrCreateMeta('device_id', () => crypto.randomUUID());
}

async function getEncryptionKey(): Promise<CryptoKey> {
  return getOrCreateMeta('encryption_key', () =>
    crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  );
}

async function nextSequence(): Promise<number> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(META_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(META_STORE_NAME);
    const get = store.get('sequence');
    let next = 1;
    get.onsuccess = () => {
      next = Number((get.result as MetaRecord | undefined)?.value || 0) + 1;
      store.put({ key: 'sequence', value: next } satisfies MetaRecord);
    };
    transaction.oncomplete = () => resolve(next);
    transaction.onerror = () => reject(transaction.error ?? new Error('Não foi possível reservar sequência GPS.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Reserva de sequência GPS cancelada.'));
  });
}

/** New GPS samples are encrypted with a non-extractable AES-GCM key before IndexedDB persistence. */
export async function enqueueFreightLocationSample(
  freightLoadId: string,
  location: EncryptedLocationPayload
): Promise<void> {
  if (!freightLoadId) throw new Error('Carga GPS não identificada.');
  if (!Number.isFinite(location.latitude) || location.latitude < -90 || location.latitude > 90 ||
      !Number.isFinite(location.longitude) || location.longitude < -180 || location.longitude > 180) {
    throw new Error('Coordenadas GPS inválidas.');
  }

  const deviceId = await getDeviceId();
  const key = await getEncryptionKey();
  const sequence = await nextSequence();
  const sampleId = crypto.randomUUID();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = new TextEncoder().encode(JSON.stringify({
    client_event_id: sampleId,
    device_sequence: sequence,
    captured_at: location.recorded_at,
    latitude: location.latitude,
    longitude: location.longitude,
    accuracy_m: location.accuracy_m,
    speed_mps: location.speed_mps,
    heading_deg: location.heading_deg,
  }));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, payload);

  const database = await openDatabase();
  const transaction = database.transaction(ENCRYPTED_STORE_NAME, 'readwrite');
  transaction.objectStore(ENCRYPTED_STORE_NAME).put({
    id: sampleId,
    freightLoadId,
    deviceId,
    sequence,
    capturedAt: location.recorded_at,
    iv: iv.slice().buffer as ArrayBuffer,
    ciphertext,
  } satisfies StoredSample);
  await transactionDone(transaction);
}

async function getPendingEncryptedSamples(freightLoadId: string): Promise<StoredSample[]> {
  const database = await openDatabase();
  const transaction = database.transaction(ENCRYPTED_STORE_NAME, 'readonly');
  const index = transaction.objectStore(ENCRYPTED_STORE_NAME).index('by_load_sequence');
  const range = IDBKeyRange.bound([freightLoadId, 0], [freightLoadId, Number.MAX_SAFE_INTEGER]);
  const request = index.getAll(range);
  const completed = transactionDone(transaction);
  const rows = await requestResult(request) as StoredSample[];
  await completed;
  return rows.sort((left, right) => left.sequence - right.sequence).slice(0, BATCH_SIZE);
}

async function removeEncryptedSamples(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const database = await openDatabase();
  const transaction = database.transaction(ENCRYPTED_STORE_NAME, 'readwrite');
  const store = transaction.objectStore(ENCRYPTED_STORE_NAME);
  ids.forEach((id) => store.delete(id));
  await transactionDone(transaction);
}

/**
 * Flushes legacy samples first, then encrypted v2 batches. Server acknowledgement
 * is required before deleting any local record; retries remain idempotent.
 */
export async function flushFreightLocationQueue(
  freightLoadId: string
): Promise<{ synced: number; error: Error | null }> {
  let synced = 0;
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return { synced, error: null };

    synced += await flushFreightLocationOutbox(freightLoadId, freightLocationOutbox, async (sample) => {
      const { error } = await supabase.rpc('record_freight_load_location_sample', {
        p_freight_load_id: sample.freight_load_id,
        p_sample_id: sample.sample_id,
        p_latitude: sample.latitude,
        p_longitude: sample.longitude,
        p_accuracy_m: sample.accuracy_m,
        p_speed_mps: sample.speed_mps,
        p_heading_deg: sample.heading_deg,
        p_sampled_at: sample.recorded_at,
      });
      if (error) {
        const syncError = new Error(error.message) as Error & { code?: string };
        syncError.code = error.code;
        throw syncError;
      }
    });

    while (true) {
      const batch = await getPendingEncryptedSamples(freightLoadId);
      if (!batch.length) break;
      const deviceId = batch[0].deviceId;
      if (batch.some((item) => item.deviceId !== deviceId)) {
        throw new Error('A fila GPS contém mais de uma identidade de dispositivo.');
      }
      const key = await getEncryptionKey();
      const samples = await Promise.all(batch.map(async (item) => {
        const plaintext = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: new Uint8Array(item.iv) },
          key,
          item.ciphertext
        );
        return JSON.parse(new TextDecoder().decode(plaintext)) as Json;
      }));
      const { data, error } = await (supabase as any).rpc('record_freight_load_location_batch', {
        p_freight_load_id: freightLoadId,
        p_device_id: deviceId,
        p_samples: samples,
      });
      if (error) {
        const syncError = new Error(error.message) as Error & { code?: string };
        syncError.code = error.code;
        throw syncError;
      }
      if (typeof data !== 'number' || data < 0) {
        throw new Error('Resposta inválida ao sincronizar posições GPS.');
      }
      await removeEncryptedSamples(batch.map((item) => item.id));
      synced += batch.length;
      if (batch.length < BATCH_SIZE) break;
    }

    return { synced, error: null };
  } catch (cause) {
    return {
      synced,
      error: cause instanceof Error ? cause : new Error('Falha ao sincronizar posições GPS.'),
    };
  }
}
