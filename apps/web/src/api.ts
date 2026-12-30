export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}
const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);
const SAFE_RETRY_DELAY_MS = 600;
const GATEWAY_UPDATE_MESSAGE =
  'Alivía está completando una actualización breve. Tus datos siguen en pantalla; espera unos segundos y vuelve a intentarlo.';

function waitForRetry(ms: number, signal?: AbortSignal | null) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const isSafeRead = method === 'GET' || method === 'HEAD';
  const maxAttempts = isSafeRead ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: Response;
    try {
      response = await fetch(`/api${path}`, {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(25000),
        ...options,
        headers: { 'Content-Type': 'application/json', ...options.headers },
      });
    } catch {
      throw new ApiError(
        navigator.onLine
          ? 'No se pudo contactar con Alivía. Comprueba el resultado antes de reenviar.'
          : 'Sin conexión. Puedes conservar la edición hasta que vuelva la red.',
        0,
      );
    }

    let result: { error?: unknown; fields?: Record<string, string> } | null = null;
    let parsedJson = false;
    try {
      result = await response.json();
      parsedJson = true;
    } catch {
      /* Non-JSON body (e.g. proxy 502/503 page) handled below. */
    }

    const serverError =
      parsedJson && typeof result?.error === 'string' && result.error.trim() ? result.error : null;

    if (
      isSafeRead &&
      attempt < maxAttempts &&
      TRANSIENT_GATEWAY_STATUSES.has(response.status) &&
      !serverError
    ) {
      try {
        await waitForRetry(SAFE_RETRY_DELAY_MS, options.signal);
        continue;
      } catch {
        throw new ApiError(GATEWAY_UPDATE_MESSAGE, response.status);
      }
    }

    if (!parsedJson) {
      if (TRANSIENT_GATEWAY_STATUSES.has(response.status)) {
        throw new ApiError(GATEWAY_UPDATE_MESSAGE, response.status);
      }
      throw new ApiError(
        'Respuesta no válida. El resultado de tu envío debe comprobarse antes de reintentar.',
        response.ok ? 0 : response.status,
      );
    }

    if (!response.ok) {
      throw new ApiError(
        serverError ??
          (TRANSIENT_GATEWAY_STATUSES.has(response.status)
            ? GATEWAY_UPDATE_MESSAGE
            : 'No se pudo completar la operación.'),
        response.status,
        result?.fields,
      );
    }
    return result as T;
  }

  throw new ApiError(GATEWAY_UPDATE_MESSAGE, 503);
}
export const post = <T>(path: string, body: unknown, headers?: Record<string, string>) =>
  api<T>(path, { method: 'POST', body: JSON.stringify(body), headers });
