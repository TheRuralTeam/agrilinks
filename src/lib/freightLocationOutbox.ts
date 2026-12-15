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

const DATABASE_NAME = 'agrilink-freight-location-outbox';
const DATABASE_VERSION = 1;
const STORE_NAME = 'samples';

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Este navegador não suporta armazenamento GPS offline.'));
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const store = database.createObjectStore(STORE_NAME, { keyPath: 'sample_id' });
          store.createIndex('freight_load_id', 'freight_load_id', { unique: false });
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
 * Sends samples sequentially and removes each one only after server acknowledgement.
 * A failed request leaves that sample and all later samples in the outbox for retry.
 */
export async function flushFreightLocationOutbox(
  freightLoadId: string,
  store: FreightLocationOutboxStore,
  send: (sample: QueuedFreightLocation) => Promise<void>
): Promise<number> {
  const samples = await store.list(freightLoadId);
  let acknowledged = 0;

  for (const sample of samples) {
    await send(sample);
    await store.remove(sample.sample_id);
    acknowledged += 1;
  }

  return acknowledged;
}
