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

type NetworkResult = { ok: boolean; status: number } | { error: unknown };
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
    if ('error' in result) {
      const message = result.error instanceof Error ? result.error.message : 'Falha de rede sem resposta do serviço.';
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

/** Fetch instrumentado exclusivamente para pedidos feitos pelo cliente Supabase. */
export const trackedSupabaseFetch: typeof fetch = async (input, init) => {
  const finish = beginNetworkRequest(input, init);
  try {
    const response = await fetch(input, init);
    finish({ ok: response.ok, status: response.status });
    return response;
  } catch (error) {
    finish({ error });
    throw error;
  }
};
