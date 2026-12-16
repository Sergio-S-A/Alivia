import React, { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react';
import './measurement';
import ReactDOM from 'react-dom/client';
import './alivia-theme.css';
import './base.css';
import LandingPage from './landing/LandingPage';
import { PageBoundary, PageRecovery } from './PageRecovery';
import { getLocationPath, subscribeLocation } from './navigation';

const AppShell = lazy(() => import('./AppShell'));

let storageReady: Promise<void> | undefined;

function ensureOperationalStorage() {
  if (!storageReady) {
    storageReady = Promise.all([import('./operational-storage'), import('./command-recovery')])
      .then(
        async ([
          { initializeOperationalStorage, operationalStorage },
          { configureCommandStorage },
        ]) => {
          await initializeOperationalStorage();
          configureCommandStorage(operationalStorage);
        },
      )
      .catch((error: unknown) => {
        storageReady = undefined;
        throw error;
      });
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

function DeferredAppRoute({ pathname }: { pathname: string }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    void ensureOperationalStorage()
      .then(() => {
        if (active) setReady(true);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  if (failed) {
    return (
      <main className="public-missing">
        <PageRecovery />
      </main>
    );
  }
  if (!ready) return <AppLoadingFallback />;
  return (
    <PageBoundary path={pathname}>
      <Suspense fallback={<AppLoadingFallback />}>
        <AppShell />
      </Suspense>
    </PageBoundary>
  );
}

function RootRouter() {
  const pathname = useSyncExternalStore(subscribeLocation, getLocationPath, () => '/');
  if (pathname === '/') return <LandingPage />;
  return <DeferredAppRoute pathname={pathname} />;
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
