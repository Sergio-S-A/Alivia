import { ApiError } from './api';

// Private, bounded, tab-session-only caches. Never persist operational data across browser sessions.
type Entry = { value: unknown; etag: string; at: number; bytes: number };
const entries = new Map<string, Entry>();
const pending = new Map<string, Promise<unknown>>();
const SESSION_VIEW_PREFIX = 'alivia:view:';
const SESSION_VIEW_TTL_MS = 10 * 60 * 1000;
const SESSION_VIEW_MAX_BYTES = 384 * 1024;
const SESSION_VIEW_MAX_ENTRIES = 6;
let generation = 0,
  bytes = 0;

function workspaceSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

function clearSessionSnapshots() {
  const storage = workspaceSessionStorage();
  if (!storage) return;
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith(SESSION_VIEW_PREFIX)) storage.removeItem(key);
    }
  } catch {
    /* Optional session snapshot cleanup. */
  }
}

function writeSessionSnapshot(path: string, entry: Entry) {
  if (!path.startsWith('/api/workspace') || entry.bytes > SESSION_VIEW_MAX_BYTES) return;
  const storage = workspaceSessionStorage();
  if (!storage) return;
  try {
    const key = SESSION_VIEW_PREFIX + path;
    const payload = JSON.stringify({ value: entry.value, etag: entry.etag, at: entry.at });
    if (payload.length > SESSION_VIEW_MAX_BYTES) return;
    const existing: Array<{ key: string; at: number }> = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !k.startsWith(SESSION_VIEW_PREFIX) || k === key) continue;
      try {
        const parsed = JSON.parse(storage.getItem(k) ?? '{}') as { at?: number };
        existing.push({ key: k, at: typeof parsed.at === 'number' ? parsed.at : 0 });
      } catch {
        existing.push({ key: k, at: 0 });
      }
    }
    if (existing.length >= SESSION_VIEW_MAX_ENTRIES) {
      existing.sort((a, b) => a.at - b.at);
      const excess = existing.length - SESSION_VIEW_MAX_ENTRIES + 1;
      for (let i = 0; i < excess; i++) storage.removeItem(existing[i].key);
    }
    storage.setItem(key, payload);
  } catch {
    /* Ignore quota or restricted-storage errors; RAM cache remains active. */
  }
}

function readSessionSnapshot(path: string): Entry | undefined {
  if (!path.startsWith('/api/workspace')) return undefined;
  const storage = workspaceSessionStorage();
  if (!storage) return undefined;
  const key = SESSION_VIEW_PREFIX + path;
  try {
    const raw = storage.getItem(key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { value?: unknown; etag?: unknown; at?: unknown };
    if (
      !parsed ||
      typeof parsed.at !== 'number' ||
      Date.now() - parsed.at > SESSION_VIEW_TTL_MS ||
      parsed.value === undefined
    ) {
      storage.removeItem(key);
      return undefined;
    }
    const entry: Entry = {
      value: parsed.value,
      etag: typeof parsed.etag === 'string' ? parsed.etag : '',
      at: parsed.at,
      bytes: raw.length,
    };
    if (!entries.has(path)) {
      entries.set(path, entry);
      bytes += entry.bytes;
    }
    return entry;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      /* Ignore storage cleanup failure. */
    }
    return undefined;
  }
}

export function clearReadCache() {
  generation++;
  entries.clear();
  pending.clear();
  bytes = 0;
  clearSessionSnapshots();
}

export function invalidateWorkspace() {
  generation++;
  pending.clear();
  for (const key of entries.keys())
    if (key.startsWith('/api/workspace')) {
      bytes -= entries.get(key)!.bytes;
      entries.delete(key);
    }
  clearSessionSnapshots();
}

export function peekReadCache<T>(path: string): T | undefined {
  const existing = entries.get(path) ?? readSessionSnapshot(path);
  return existing?.value as T | undefined;
}

export async function cachedRead<T>(
  path: string,
  maxAge = 0,
  signal?: AbortSignal,
  options?: { priority?: 'high' | 'low' },
): Promise<T> {
  if (signal?.aborted) throw new DOMException('Consulta sustituida.', 'AbortError');
  const cached = entries.get(path) ?? readSessionSnapshot(path);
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
      writeSessionSnapshot(path, cached);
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
        const stored: Entry = {
          value,
          etag: response.headers.get('ETag') ?? '',
          at: Date.now(),
          bytes: size,
        };
        entries.set(path, stored);
        bytes += size;
        writeSessionSnapshot(path, stored);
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
