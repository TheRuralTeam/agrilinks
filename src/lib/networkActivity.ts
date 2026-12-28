export type SupabaseService = 'autenticação' | 'base de dados' | 'armazenamento' | 'funções' | 'serviço AgriLink';

export interface ActiveNetworkRequest {
  id: number;
  service: SupabaseService;
  method: string;
  startedAt: number;
}

export interface NetworkFailure {
  service: SupabaseService;
  occurredAt: number;
  status?: number;
  message: string;
}

export interface NetworkActivitySnapshot {
  activeRequests: ActiveNetworkRequest[];
  lastFailure: NetworkFailure | null;
  lastSuccessAt: number | null;
}

type NetworkResult = { ok: boolean; status: number } | { error: unknown } | { cancelled: true };
type Listener = (snapshot: NetworkActivitySnapshot) => void;

let sequence = 0;
let snapshot: NetworkActivitySnapshot = {
  activeRequests: [],
  lastFailure: null,
  lastSuccessAt: null,
};
const listeners = new Set<Listener>();

function publish(next: NetworkActivitySnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener(snapshot));
}

function getService(input: RequestInfo | URL): SupabaseService {
  const rawUrl = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.toString()
      : input.url;

  try {
    const path = new URL(rawUrl, window.location.origin).pathname;
    if (path.includes('/auth/v1/')) return 'autenticação';
    if (path.includes('/rest/v1/')) return 'base de dados';
    if (path.includes('/storage/v1/')) return 'armazenamento';
    if (path.includes('/functions/v1/')) return 'funções';
  } catch {
    // A URL pode ser relativa ou estar indisponível num ambiente de teste.
  }

  return 'serviço AgriLink';
}

export function getNetworkActivitySnapshot() {
  return snapshot;
}

export function subscribeNetworkActivity(listener: Listener) {
  listeners.add(listener);
  listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
}

export function beginNetworkRequest(input: RequestInfo | URL, init?: RequestInit) {
  const id = ++sequence;
  const service = getService(input);
  const method = (init?.method || (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')).toUpperCase();
  const request: ActiveNetworkRequest = { id, service, method, startedAt: Date.now() };

  publish({
    ...snapshot,
    activeRequests: [...snapshot.activeRequests, request],
  });

  let finished = false;
  return (result: NetworkResult) => {
    if (finished) return;
    finished = true;

    const activeRequests = snapshot.activeRequests.filter((item) => item.id !== id);
    if ('cancelled' in result) {
      publish({ ...snapshot, activeRequests });
      return;
    }
    if ('error' in result) {
      const rawMessage = result.error instanceof Error ? result.error.message : '';
      const message = rawMessage.includes('excedeu o limite')
        ? rawMessage
        : 'Não foi possível obter resposta do serviço.';
      publish({
        ...snapshot,
        activeRequests,
        lastFailure: { service, occurredAt: Date.now(), message },
      });
      return;
    }

    if (result.status >= 500) {
      publish({
        ...snapshot,
        activeRequests,
        lastFailure: {
          service,
          occurredAt: Date.now(),
          status: result.status,
          message: `O serviço respondeu com erro HTTP ${result.status}.`,
        },
      });
      return;
    }

    publish({
      ...snapshot,
      activeRequests,
      lastFailure: snapshot.lastFailure?.service === service ? null : snapshot.lastFailure,
      lastSuccessAt: result.ok ? Date.now() : snapshot.lastSuccessAt,
    });
  };
}

const SAFE_READ_TIMEOUT_MS = 20_000;

/** Fetch instrumentado exclusivamente para pedidos feitos pelo cliente Supabase. */
export const trackedSupabaseFetch: typeof fetch = async (input, init) => {
  const finish = beginNetworkRequest(input, init);
  const method = (init?.method || (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')).toUpperCase();
  const isSafeRead = method === 'GET' || method === 'HEAD';
  const controller = isSafeRead ? new AbortController() : null;
  const originalSignals = [
    init?.signal,
    typeof Request !== 'undefined' && input instanceof Request ? input.signal : undefined,
  ].filter((signal): signal is AbortSignal => Boolean(signal));
  const relayAbort = () => controller?.abort();
  originalSignals.forEach((signal) => {
    if (signal.aborted) relayAbort();
    else signal.addEventListener('abort', relayAbort, { once: true });
  });

  let timedOut = false;
  const timeoutId = controller
    ? globalThis.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, SAFE_READ_TIMEOUT_MS)
    : null;

  try {
    const requestInit = controller ? { ...init, signal: controller.signal } : init;
    const response = await fetch(input, requestInit);
    finish({ ok: response.ok, status: response.status });
    return response;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError' && !timedOut) {
      finish({ cancelled: true });
    } else if (timedOut) {
      finish({ error: new Error('O pedido de leitura excedeu o limite de 20 segundos.') });
    } else {
      finish({ error });
    }
    throw error;
  } finally {
    if (timeoutId !== null) globalThis.clearTimeout(timeoutId);
    originalSignals.forEach((signal) => signal.removeEventListener('abort', relayAbort));
  }
};
