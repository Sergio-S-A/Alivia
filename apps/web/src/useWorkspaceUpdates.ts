import { useEffect, useRef } from 'react';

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
    let source: EventSource | undefined;
    let connected = false,
      openedOnce = false,
      retryAt = 0,
      refreshTimer: number | undefined;
    let pending = false,
      refreshing = false,
      disposed = false;
    const visible = () => document.visibilityState === 'visible' && navigator.onLine;

    function flush() {
      refreshTimer = undefined;
      if (disposed || !visible() || !pending || refreshing) return;
      if (!callbacks.current.canRefresh()) {
        refreshTimer = window.setTimeout(flush, 300);
        return;
      }
      pending = false;
      refreshing = true;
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

    function close() {
      source?.close();
      source = undefined;
      connected = false;
    }

    function connect() {
      if (!visible() || source || Date.now() < retryAt || typeof EventSource === 'undefined')
        return;
      const stream = new EventSource(`/api/workspace-events?screen=${encodeURIComponent(screen!)}`);
      source = stream;
      stream.onopen = () => {
        if (source !== stream) return;
        connected = true;
        openedOnce = true;
        // Catch the gap between the previous workspace read and subscribing.
        enqueueRefresh();
      };
      stream.addEventListener('workspace', () => {
        if (source === stream) enqueueRefresh();
      });
      stream.onerror = () => {
        if (source !== stream) return;
        const wasOpen = connected;
        close();
        retryAt = Date.now() + (openedOnce ? 30_000 + Math.floor(Math.random() * 15_000) : 300_000);
        if (wasOpen && visible()) enqueueRefresh();
      };
    }

    function visibility() {
      if (!visible()) {
        close();
        return;
      }
      connect();
      enqueueRefresh();
    }

    function online() {
      retryAt = 0;
      visibility();
    }

    connect();
    const timer = window.setInterval(() => {
      if (!visible() || connected) return;
      connect();
      enqueueRefresh();
    }, 15_000);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', visibility);
    window.addEventListener('offline', visibility);
    window.addEventListener('online', online);
    return () => {
      disposed = true;
      close();
      window.clearTimeout(refreshTimer);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', visibility);
      window.removeEventListener('offline', visibility);
      window.removeEventListener('online', online);
    };
  }, [screen, identity]);
}
