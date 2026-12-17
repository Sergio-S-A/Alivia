import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { deferredPage } from './deferred-page';
import { PageBoundary, PageRecovery } from './PageRecovery';
import { navigate } from './navigation';
import { trackingCodeFor } from './public-route';

const PublicTracking = deferredPage('PublicTracking', () =>
  import('./PublicTracking').then((m) => m.default),
);
const PublicTransactions = deferredPage('PublicTransactions', () =>
  import('./PublicTransactions').then((m) => m.default),
);

export default function PublicRoute({ path, search }: { path: string; search: string }) {
  const previousPath = useRef(path);
  useEffect(() => {
    if (path === '/transacciones') navigate('/movimientos' + search, true);
  }, [path, search]);
  useEffect(() => {
    if (previousPath.current !== path) {
      previousPath.current = path;
      window.scrollTo(0, 0);
      requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }));
    }
  }, [path]);

  const code = trackingCodeFor(path);
  const page = code === null ? 'movements' : 'tracking';
  const [loaded, setLoaded] = useState<Partial<Record<typeof page, boolean>>>({});
  const ready = loaded[page];
  useEffect(() => {
    if (ready !== undefined) return;
    let active = true;
    const view = page === 'tracking' ? PublicTracking : PublicTransactions;
    const settle = (ok: boolean) => {
      if (active) setLoaded((previous) => ({ ...previous, [page]: ok }));
    };
    // Mount as soon as its module is ready: the screen starts its own data request on mount.
    void view.preload().then(
      () => settle(true),
      () => settle(false),
    );
    return () => {
      active = false;
    };
  }, [page, ready]);

  return (
    <PageBoundary path={path}>
      {ready === undefined ? (
        <div className="page-loading" role="status">
          <Loader2 className="spin" size={20} />
          Cargando tu espacio…
        </div>
      ) : !ready ? (
        <PageRecovery />
      ) : code !== null ? (
        <PublicTracking code={code || undefined} search={search} />
      ) : (
        <PublicTransactions search={search} />
      )}
    </PageBoundary>
  );
}
