import { ApiError } from './api';

// Private, bounded, session-only caches. Never persist operational data to disk.
type Entry = { value: unknown; etag: string; at: number; bytes: number };
const entries = new Map<string, Entry>();
const pending = new Map<string, Promise<unknown>>();
let generation = 0,
  bytes = 0;
export function clearReadCache() {
  generation++;
  entries.clear();
  pending.clear();
  bytes = 0;
}
export function invalidateWorkspace() {
  generation++;
  pending.clear();
  for (const key of entries.keys())
    if (key.startsWith('/api/workspace')) {
      bytes -= entries.get(key)!.bytes;
      entries.delete(key);
    }
}
export function peekReadCache<T>(path: string): T | undefined {
  return entries.get(path)?.value as T | undefined;
}
export async function cachedRead<T>(
  path: string,
  maxAge = 0,
  signal?: AbortSignal,
  options?: { priority?: 'high' | 'low' },
): Promise<T> {
  if (signal?.aborted) throw new DOMException('Consulta sustituida.', 'AbortError');
  const cached = entries.get(path);
  if (cached && maxAge && Date.now() - cached.at < maxAge) return cached.value as T;
  if (!signal && pending.has(path)) return pending.get(path) as Promise<T>;
  const epoch = generation;
  const promise = (async () => {
    let response: Response;
    try {
      const requestInit: RequestInit & { priority?: 'high' | 'low' } = {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(25000)])
          : AbortSignal.timeout(25000),
        headers: cached?.etag ? { 'If-None-Match': cached.etag } : {},
        ...(options?.priority ? { priority: options.priority } : {}),
      };
      response = await fetch(path, requestInit);
    } catch {
      if (signal?.aborted) throw new DOMException('Consulta sustituida.', 'AbortError');
      throw new ApiError(
        'No se pudo actualizar. Conservamos la última información; comprueba la conexión.',
        0,
      );
    }
    if (response.status === 304 && cached) {
      cached.at = Date.now();
      return cached.value as T;
    }
    const text = await response.text();
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw new ApiError('Respuesta no válida al consultar información.', response.status);
    }
    if (!response.ok) {
      if (response.status === 401 && epoch === generation) clearReadCache();
      throw new ApiError(
        value.error ?? 'No se pudo consultar información.',
        response.status,
        value.fields,
      );
    }
    if (epoch === generation) {
      const size = new TextEncoder().encode(text).length;
      if (size <= 12 * 1024 * 1024) {
        if (entries.has(path)) {
          bytes -= entries.get(path)!.bytes;
          entries.delete(path);
        }
        while (entries.size && (bytes + size > 16 * 1024 * 1024 || entries.size >= 24)) {
          const first = entries.keys().next().value!;
          bytes -= entries.get(first)!.bytes;
          entries.delete(first);
        }
        entries.set(path, {
          value,
          etag: response.headers.get('ETag') ?? '',
          at: Date.now(),
          bytes: size,
        });
        bytes += size;
      }
    }
    return value as T;
  })();
  if (!signal) pending.set(path, promise);
  try {
    return await promise;
  } finally {
    if (pending.get(path) === promise) pending.delete(path);
  }
}
