import React, { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react';
import './measurement';
import ReactDOM from 'react-dom/client';
import './alivia-theme.css';
import './base.css';
import { PageBoundary, PageRecovery } from './PageRecovery';
import { getLocationRoute, subscribeLocation } from './navigation';
import PublicRoute from './PublicRoute';
import { isPublicTransparencyPath } from './public-route';
import { isLoginRoute } from './landing/guided-access';
import { loadAppShell, preloadAppWorkspace } from './app-preload';
import { subscribeNetworkProfile, syncNetworkDocumentFlag } from './network-profile';

syncNetworkDocumentFlag();
subscribeNetworkProfile(syncNetworkDocumentFlag);

const LandingPage = lazy(() => import('./landing/LandingPage'));
const LoginRoute = lazy(() => import('./LoginRoute'));
const AppShell = lazy(loadAppShell);

const SLOW_LOAD_NOTICE_MS = 4000;

function AppLoadingFallback({ message = 'Cargando Alivía…' }: { message?: string }) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_LOAD_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <p>{message}</p>
      {slow && (
        <p className="loading-slow-hint">
          La conexión está lenta. Seguimos cargando sin cerrar tu sesión.
        </p>
      )}
    </div>
  );
}

function DeferredAppRoute({ pathname }: { pathname: string }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    // Download AppShell and initialize local operational storage in parallel.
    void preloadAppWorkspace()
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
  const route = useSyncExternalStore(subscribeLocation, getLocationRoute, () => '/');
  const query = route.indexOf('?');
  const pathname = query === -1 ? route : route.slice(0, query);
  const search = query === -1 ? '' : route.slice(query);
  if (pathname === '/') {
    return (
      <PageBoundary path={pathname}>
        <Suspense fallback={<AppLoadingFallback />}>
          <LandingPage />
        </Suspense>
      </PageBoundary>
    );
  }
  if (isPublicTransparencyPath(pathname)) return <PublicRoute path={pathname} search={search} />;
  if (isLoginRoute(pathname)) {
    return (
      <PageBoundary path={pathname}>
        <Suspense fallback={<AppLoadingFallback message="Abriendo acceso…" />}>
          <LoginRoute search={search} />
        </Suspense>
      </PageBoundary>
    );
  }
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
