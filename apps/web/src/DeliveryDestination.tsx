import { lazy, Suspense, useEffect, useState } from 'react';
import type { Data, Destination, Point, Route } from './types';
import { cachedRead } from './read-cache';
import { Alert } from './ui';

const LocationPicker = lazy(() => import('./LocationPicker'));
export default function DeliveryDestination({
  data,
  operation,
  route,
  origin,
  originLabel,
  compact = false,
  initialOpen = false,
  presentation = 'toggle',
}: {
  data: Data;
  operation: { destination?: Destination; requestId?: string; communeId: string };
  route?: Route;
  origin?: Point | null;
  originLabel?: string;
  compact?: boolean;
  initialOpen?: boolean;
  presentation?: 'toggle' | 'inline';
}) {
  const destination =
    operation.destination ?? data.requests.find((r) => r.id === operation.requestId)?.destination;
  const [expanded, setOpen] = useState(initialOpen),
    [geometry, setGeometry] = useState<Route>(),
    [error, setError] = useState<unknown>();
  const open = presentation === 'inline' || expanded;
  useEffect(() => {
    let current = true;
    setGeometry(undefined);
    setError(null);
    if (open && route?.resource)
      void cachedRead<Route>(`/api${route.resource}`, 3600000)
        .then((value) => {
          if (current) setGeometry(value);
        })
        .catch((error) => {
          if (current) setError(error);
        });
    return () => {
      current = false;
    };
  }, [open, route?.resource]);
  if (!destination) return null;
  const selected = route?.resource ? geometry : route;
  const coordinates = (
    <details className={presentation === 'inline' ? 'details destination-coordinates' : 'details'}>
      <summary>Coordenadas</summary>
      <small>{destination.position.join(', ')}</small>
    </details>
  );
  return (
    <div className={`delivery-destination ${initialOpen ? 'destination-map-preview' : ''}`}>
      <strong>
        {!compact && 'Destino: '}
        {destination.name}
      </strong>
      {destination.reference &&
        destination.reference.localeCompare(destination.name, 'es', { sensitivity: 'base' }) !==
          0 && <p>{destination.reference}</p>}
      {presentation === 'toggle' && (
        <button
          type="button"
          className="btn text"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Ocultar mapa' : compact ? 'Ver mapa' : 'Ver destino en el mapa'}
        </button>
      )}
      {open && (
        <>
          {presentation === 'toggle' && coordinates}
          <ErrorHint error={error} />
          <Suspense fallback={<p role="status">Cargando mapa…</p>}>
            <LocationPicker
              caption={
                <>
                  <strong>
                    {originLabel ? `${originLabel} → ` : ''}
                    {destination.name}
                  </strong>
                  <span>
                    {selected?.available ? 'Recorrido de referencia' : 'Ubicaciones registradas'}
                  </span>
                </>
              }
              point={destination.position}
              map={data.map}
              origin={origin}
              path={selected?.available ? selected.points : undefined}
            />
          </Suspense>
          {presentation === 'inline' && coordinates}
        </>
      )}
    </div>
  );
}
function ErrorHint({ error }: { error: unknown }) {
  return error ? (
    <Alert tone="warning">No se pudo cargar el trazado. El destino confirmado sigue visible.</Alert>
  ) : null;
}
