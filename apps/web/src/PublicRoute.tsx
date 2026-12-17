import { Suspense, useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { deferredPage } from './deferred-page';
import { PageBoundary } from './PageRecovery';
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
  return (
    <PageBoundary path={path}>
      <Suspense
        fallback={
          <div className="page-loading" role="status">
            <Loader2 className="spin" size={20} />
            Cargando tu espacio…
          </div>
        }
      >
        {code !== null ? (
          <PublicTracking code={code || undefined} search={search} />
        ) : (
          <PublicTransactions search={search} />
        )}
      </Suspense>
    </PageBoundary>
  );
}
