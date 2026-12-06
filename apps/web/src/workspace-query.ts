import { ApiError } from './api';
import {
  cachedRead,
  clearReadCache as clear,
  invalidateWorkspace as invalidate,
} from './read-cache';

export async function readWorkspace<T>(path: string): Promise<T> {
  try {
    return await cachedRead<T>(path, 0);
  } catch (error) {
    if (error instanceof ApiError && error.status >= 500) {
      return cachedRead<T>(path, 0);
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
