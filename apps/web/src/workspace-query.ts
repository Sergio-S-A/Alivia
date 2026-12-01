import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';
import {
  cachedRead,
  clearReadCache as clear,
  invalidateWorkspace as invalidate,
} from './read-cache';

const client = new QueryClient({ defaultOptions: { queries: { gcTime: 10_000 } } });

export function readWorkspace<T>(path: string) {
  return client.fetchQuery({
    queryKey: ['workspace', path],
    queryFn: ({ signal }) => cachedRead<T>(path, 0, signal),
    retry: (attempt, error) => attempt < 1 && error instanceof ApiError && error.status >= 500,
    networkMode: 'always',
  });
}

export function clearReadCache() {
  clear();
  client.clear();
}

export function invalidateWorkspace() {
  invalidate();
  client.removeQueries({ queryKey: ['workspace'] });
}
