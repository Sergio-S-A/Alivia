import { useEffect, useRef } from 'react';

const POLL_INTERVAL_MS = 30_000;
const FOCUS_COOLDOWN_MS = 5_000;

export function useWorkspaceUpdates(
  screen: string | null,
  identity: string | undefined,
  refresh: () => Promise<void>,
  canRefresh: () => boolean,
) {
  const callbacks = useRef({ refresh, canRefresh });
  callbacks.current = { refresh, canRefresh };

  useEffect(() => {
    if (!identity || !screen) return;
    let refreshTimer: number | undefined;
    let pending = false;
    let refreshing = false;
    let disposed = false;
    let lastRefreshAt = Date.now();
    const visible = () => document.visibilityState === 'visible' && navigator.onLine;

    function flush() {
      refreshTimer = undefined;
      if (disposed || !visible() || !pending || refreshing) return;
      if (!callbacks.current.canRefresh()) {
        refreshTimer = window.setTimeout(flush, 500);
        return;
      }
      pending = false;
      refreshing = true;
      lastRefreshAt = Date.now();
      void callbacks.current
        .refresh()
        .catch(() => {})
        .finally(() => {
          refreshing = false;
          if (pending && !disposed) enqueueRefresh();
        });
    }

    function enqueueRefresh() {
      pending = true;
      if (!refreshing && refreshTimer === undefined) refreshTimer = window.setTimeout(flush, 200);
    }

    function onVisibilityOrFocus() {
      if (!visible()) return;
      if (Date.now() - lastRefreshAt < FOCUS_COOLDOWN_MS) return;
      enqueueRefresh();
    }

    function onOnline() {
      if (!visible()) return;
      enqueueRefresh();
    }

    const timer = window.setInterval(() => {
      if (!visible()) return;
      enqueueRefresh();
    }, POLL_INTERVAL_MS);

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('online', onOnline);
    return () => {
      disposed = true;
      window.clearTimeout(refreshTimer);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [screen, identity]);
}
