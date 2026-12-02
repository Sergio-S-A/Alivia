import { lazy, Suspense, useEffect, useState } from 'react';
import type { Route } from './types';
import type { Props } from './LeafletMap';
import { cachedRead } from './read-cache';
import { Alert } from './ui';
export type { MapRoute } from './LeafletMap';
const LeafletMap = lazy(() => import('./LeafletMap'));

export default function GeoMap(props: Props) {
  const resources = [
    ...new Set(
      [props.route, ...(props.routes?.map((r) => r.route) ?? [])].flatMap((r) =>
        r?.resource ? [r.resource] : [],
      ),
    ),
  ];
  const resourceKey = resources.join('|');
  const [loaded, setLoaded] = useState<Record<string, Route>>({}),
    [error, setError] = useState<unknown>(null),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setError(null);
    if (!resources.length) return;
    void Promise.all(
      resources.map(
        async (resource) =>
          [
            resource,
            { ...(await cachedRead<Route>(`/api${resource}`, 3600000)), resource },
          ] as const,
      ),
    )
      .then((results) => {
        if (current) setLoaded(Object.fromEntries(results));
      })
      .catch((e) => {
        if (current) setError(e);
      });
    return () => {
      current = false;
    };
  }, [resourceKey, retry]);
  const resolved = (route?: Route) => (route?.resource ? loaded[route.resource] : route);
  const route = resolved(props.route);
  const waiting = resources.some((r) => !loaded[r]);
  // Keep the map mounted while a new route is fetched; mark its unavailable overlay explicitly.
  return (
    <>
      {error && (
        <Alert tone="warning">
          No se pudo cargar el trazado.{' '}
          <button className="btn text" onClick={() => setRetry((n) => n + 1)}>
            Reintentar recorrido
          </button>
        </Alert>
      )}
      {waiting && !error && (
        <p className="map-fetch-status" role="status">
          Cargando trazado de referencia…
        </p>
      )}
      <Suspense
        fallback={
          <div className="map-placeholder" role="status">
            Preparando mapa…
          </div>
        }
      >
        <LeafletMap
          {...props}
          route={route}
          scenario={route?.scenario ?? (props.route?.resource ? undefined : props.scenario)}
          routes={props.routes?.map((r) => ({ ...r, route: resolved(r.route) }))}
        />
      </Suspense>
    </>
  );
}
