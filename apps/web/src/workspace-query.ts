import { ApiError } from './api';
import {
  cachedRead,
  clearReadCache as clear,
  invalidateWorkspace as invalidate,
  peekReadCache,
} from './read-cache';

export function peekWorkspace<T>(path: string): T | undefined {
  return peekReadCache<T>(path);
}

export async function readWorkspace<T>(
  path: string,
  options?: { background?: boolean },
): Promise<T> {
  const fetchOptions = options?.background ? ({ priority: 'low' } as const) : undefined;
  try {
    return await cachedRead<T>(path, 0, undefined, fetchOptions);
  } catch (error) {
    if (error instanceof ApiError && error.status >= 500) {
      return cachedRead<T>(path, 0, undefined, fetchOptions);
    }
    throw error;
  }
}

export function clearReadCache() {
  clear();
}

export function invalidateWorkspace() {
  invalidate();
}
