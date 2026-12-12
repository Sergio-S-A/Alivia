import React, { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react';
import './measurement';
import ReactDOM from 'react-dom/client';
import './alivia-theme.css';
import './base.css';
import LandingPage from './landing/LandingPage';
import { getLocationPath, subscribeLocation } from './navigation';

const AppShell = lazy(() => import('./AppShell'));

let storageReady: Promise<void> | undefined;

function ensureOperationalStorage() {
  if (!storageReady) {
    storageReady = Promise.all([
      import('./operational-storage'),
      import('./command-recovery'),
    ]).then(
      async ([
        { initializeOperationalStorage, operationalStorage },
        { configureCommandStorage },
      ]) => {
        await initializeOperationalStorage();
        configureCommandStorage(operationalStorage);
      },
    );
  }
  return storageReady;
}

function AppLoadingFallback() {
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <p>Cargando Alivía…</p>
    </div>
  );
}

function DeferredAppRoute() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void ensureOperationalStorage().then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!ready) return <AppLoadingFallback />;
  return (
    <Suspense fallback={<AppLoadingFallback />}>
      <AppShell />
    </Suspense>
  );
}

function RootRouter() {
  const pathname = useSyncExternalStore(subscribeLocation, getLocationPath, () => '/');
  if (pathname === '/') return <LandingPage />;
  return <DeferredAppRoute />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootRouter />
  </React.StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener(
    'load',
    () => {
      void navigator.serviceWorker.register('/alivia-offline-worker.js').catch(() => {
        // The online application is available even when the browser declines offline storage.
      });
    },
    { once: true },
  );
}
