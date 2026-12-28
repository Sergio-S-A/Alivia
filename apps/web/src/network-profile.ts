import { useEffect, useState } from 'react';

const POLL_INTERVAL_MS = 30_000;
const POLL_INTERVAL_3G_MS = 60_000;
const POLL_INTERVAL_SLOW_MS = 120_000;

export interface NetworkInfo {
  effectiveType?: string;
  saveData?: boolean;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
}

export function networkConnection(): NetworkInfo | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: NetworkInfo }).connection;
}

export function isConstrainedNetwork(connection: NetworkInfo | undefined = networkConnection()) {
  if (!connection) return false;
  return (
    Boolean(connection.saveData) ||
    connection.effectiveType === 'slow-2g' ||
    connection.effectiveType === '2g'
  );
}

export function pollIntervalForConnection(
  connection: NetworkInfo | undefined = networkConnection(),
) {
  if (!connection) return POLL_INTERVAL_MS;
  if (isConstrainedNetwork(connection)) return POLL_INTERVAL_SLOW_MS;
  if (connection.effectiveType === '3g') return POLL_INTERVAL_3G_MS;
  return POLL_INTERVAL_MS;
}

export function subscribeNetworkProfile(listener: () => void) {
  const connection = networkConnection();
  connection?.addEventListener?.('change', listener);
  return () => {
    connection?.removeEventListener?.('change', listener);
  };
}

export function syncNetworkDocumentFlag() {
  if (typeof document === 'undefined') return;
  if (isConstrainedNetwork()) document.documentElement.dataset.saveData = '1';
  else delete document.documentElement.dataset.saveData;
}

export function useConstrainedNetwork() {
  const [constrained, setConstrained] = useState(() => isConstrainedNetwork());
  useEffect(() => {
    const update = () => setConstrained(isConstrainedNetwork());
    update();
    return subscribeNetworkProfile(update);
  }, []);
  return constrained;
}
