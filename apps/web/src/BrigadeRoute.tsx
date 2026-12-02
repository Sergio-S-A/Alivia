import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react';
import { LocateFixed, Maximize2, Route as RouteIcon } from 'lucide-react';
import { api } from './api';
import { Alert, ErrorBox, WorkspaceRefreshContext, date, ngoName, communeName } from './ui';
import { invalidateWorkspace } from './read-cache';
import { useOptionalDeviceLocation } from './LocationContext';
import { canBrigade } from './responder-permissions';
import type { Data, Dispatch, Point, Route } from './types';

const LocationPicker = lazy(() => import('./LocationPicker'));
export default function BrigadeRoute({
  data,
  dispatch: x,
  closed,
}: {
  data: Data;
  dispatch: Dispatch;
  closed: boolean;
}) {
  const warehouse = data.warehouses.find((row) => row.id === x.warehouseId);
  const destination =
    x.destination ?? data.requests.find((row) => row.id === x.requestId)?.destination;
  const point =
    destination?.position ?? data.communes.find((row) => row.id === x.communeId)?.position;
  const recorded = x.originAtWithdrawal;
  const warehousePoint =
    recorded?.position ?? warehouse?.geography?.position ?? warehouse?.position;
  const [leg, setLeg] = useState<'delivery' | 'pickup'>('delivery'),
    [fit, setFit] = useState(0);
  const [result, setResult] = useState<{ signature: string; route: Route }>(),
    [loading, setLoading] = useState(false),
    [error, setError] = useState<unknown>();
  const device = useOptionalDeviceLocation(),
    refresh = useContext(WorkspaceRefreshContext);
  const pickup = leg === 'pickup' && !x.withdrawnAt && !closed;
  const base = pickup ? undefined : x.withdrawnAt ? x.routeAtWithdrawal : x.route;
  const signature = JSON.stringify([
    x.id,
    pickup,
    warehousePoint,
    point,
    x.withdrawnAt,
    pickup ? device?.location?.position : null,
  ]);
  const currentSignature = useRef(signature),
    controller = useRef<AbortController | null>(null);
  currentSignature.current = signature;
  const selected = result?.signature === signature ? result.route : base;
  const origin: Point | null = pickup
    ? (device?.location?.position ?? null)
    : (recorded?.position ??
      (x.withdrawnAt
        ? (selected?.origin ?? selected?.points?.[0] ?? null)
        : (warehousePoint ?? null)));
  const target = pickup ? warehousePoint : point;
  const originName = pickup
    ? 'Tu ubicación del dispositivo'
    : (recorded?.name ?? warehouse?.name ?? ngoName(data, x.ngoId));
  const targetName = pickup
    ? (warehouse?.name ?? 'Almacén de recogida')
    : (destination?.name ?? communeName(data, x.communeId));
  const allowed =
    !closed &&
    canBrigade(data, 'transfers') &&
    (!data.responderAccessVersion || x.brigadeId === data.user.entityId);
  useEffect(() => {
    controller.current?.abort();
    setError(null);
    setLoading(false);
    if (!base?.resource || result?.signature === signature) return;
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    void api<Route>(base.resource, { signal: request.signal })
      .then((route) => {
        if (!request.signal.aborted && currentSignature.current === signature)
          setResult({ signature, route });
      })
      .catch((error) => {
        if (!request.signal.aborted && currentSignature.current === signature) setError(error);
      })
      .finally(() => {
        if (!request.signal.aborted && currentSignature.current === signature) setLoading(false);
      });
    return () => request.abort();
    // A data refresh with the same journey must preserve the selected route and map view.
  }, [signature, base?.resource]);
  async function calculate() {
    const request = new AbortController();
    controller.current?.abort();
    controller.current = request;
    setLoading(true);
    setError(null);
    try {
      const route = await api<Route>('/geography/route', {
        method: 'POST',
        signal: request.signal,
        body: JSON.stringify({
          dispatchId: x.id,
          leg: pickup ? 'pickup' : 'delivery',
          ...(pickup ? { origin: device?.location?.position } : {}),
        }),
      });
      if (!request.signal.aborted && currentSignature.current === signature) {
        setResult({ signature, route });
        invalidateWorkspace();
        void refresh?.refresh();
      }
    } catch (error) {
      if (!request.signal.aborted && currentSignature.current === signature) setError(error);
    } finally {
      if (!request.signal.aborted && currentSignature.current === signature) setLoading(false);
    }
  }
  const distance =
    selected?.available && Number.isFinite(selected.distance)
      ? `${(selected.distance! / 1000).toFixed(1)} km`
      : null;
  const duration =
    selected?.available && Number.isFinite(selected.duration)
      ? `${Math.max(1, Math.round(selected.duration! / 60))} min estimados`
      : null;
  return (
    <section className="brigade-journey" aria-label="Recorrido del traslado">
      <div className="brigade-route-heading">
        <h2>{closed ? 'Ubicaciones y recorrido registrado' : 'Recorrido del traslado'}</h2>
        <button className="btn text" type="button" onClick={() => setFit((value) => value + 1)}>
          <Maximize2 size={16} />
          Ver puntos completos
        </button>
      </div>
      {!x.withdrawnAt && !closed && (
        <div className="brigade-route-tabs" aria-label="Etapa del recorrido">
          <button type="button" aria-pressed={!pickup} onClick={() => setLeg('delivery')}>
            Recogida → entrega
          </button>
          <button type="button" aria-pressed={pickup} onClick={() => setLeg('pickup')}>
            Cómo llegar al almacén
          </button>
        </div>
      )}
      <div className="brigade-endpoints">
        <div>
          <span className="endpoint-letter">A</span>
          <div>
            <small>{pickup ? 'Punto de partida' : 'Recogida'}</small>
            <strong>{pickup && !device?.location ? 'Ubicación no indicada' : originName}</strong>
            {!pickup && (
              <p>
                {recorded?.reference ??
                  warehouse?.geography?.reference ??
                  'Sin referencia adicional'}
              </p>
            )}
          </div>
        </div>
        <div>
          <span className="endpoint-letter destination">B</span>
          <div>
            <small>{pickup ? 'Almacén' : 'Entrega'}</small>
            <strong>{targetName}</strong>
            <p>{pickup ? warehouse?.geography?.reference : destination?.reference}</p>
          </div>
        </div>
      </div>
      {pickup && device && (
        <div className="brigade-device-location">
          <button
            type="button"
            className="btn secondary"
            disabled={device.locating}
            onClick={() => void device.requestLocation()}
          >
            <LocateFixed size={16} />
            {device.locating
              ? 'Obteniendo ubicación…'
              : device.location
                ? 'Actualizar mi ubicación'
                : 'Usar mi ubicación'}
          </button>
          {device.message && <p role="status">{device.message}</p>}
        </div>
      )}
      {target ? (
        <Suspense fallback={<p role="status">Cargando mapa…</p>}>
          <LocationPicker
            point={target}
            origin={origin}
            path={selected?.available ? selected.points : undefined}
            map={data.map}
            endpointLabels
            fitKey={fit}
            focusKey={`${x.id}:${pickup ? 'pickup' : 'delivery'}`}
            caption={
              <>
                <strong>
                  {originName} → {targetName}
                </strong>
                <span>
                  {selected?.available ? 'Recorrido de referencia' : 'Ubicaciones registradas'}
                </span>
              </>
            }
          />
        </Suspense>
      ) : (
        <Alert tone="warning">
          Falta una ubicación registrada. El mapa no sustituye los datos del traslado.
        </Alert>
      )}
      <div className="brigade-route-result" aria-live="polite">
        <strong>
          {loading
            ? 'Consultando recorrido…'
            : selected?.available
              ? [distance, duration].filter(Boolean).join(' · ') ||
                'Recorrido de referencia disponible'
              : (selected?.reason ?? 'Ubicaciones registradas. Sin recorrido vial calculado.')}
        </strong>
        {selected?.available && (
          <small>
            {selected.source}
            {selected.capturedAt ? ` · ${date(selected.capturedAt)}` : ''}
          </small>
        )}
      </div>
      <ErrorBox error={error} />
      {allowed && data.map.routingEnabled && (
        <>
          <button
            type="button"
            className="btn secondary"
            disabled={loading || !target || (pickup && !device?.location)}
            onClick={() => void calculate()}
          >
            <RouteIcon size={17} />
            {loading
              ? 'Calculando…'
              : selected?.available
                ? 'Consultar cálculo vial'
                : 'Calcular recorrido por vías'}
          </button>
          <p className="field-hint">
            OSRM consulta los puntos A y B mostrados. El tiempo es una estimación; el cálculo no
            certifica acceso transitable.
          </p>
        </>
      )}
      {!closed && !data.map.routingEnabled && (
        <p className="field-hint">
          El cálculo vial no está disponible en esta instalación. Los puntos registrados siguen
          visibles.
        </p>
      )}
      {x.routeVerification && (
        <p className={`brigade-access-note ${x.routeVerification.available ? '' : 'blocked'}`}>
          <strong>
            {x.routeVerification.available
              ? 'Acceso reportado transitable'
              : 'Acceso reportado bloqueado'}
          </strong>
          <span>{x.routeVerification.source}</span>
          <small>
            {date(x.routeVerification.at)}
            {x.routeVerificationExpiresAt
              ? ` · vigencia hasta ${date(x.routeVerificationExpiresAt)}`
              : ''}
          </small>
        </p>
      )}
      {x.routeVerification?.available === false && !closed && (
        <Alert tone="warning">
          Un nuevo cálculo no habilita la salida. Comprueba el acceso y reanuda el traslado cuando
          corresponda.
        </Alert>
      )}
      {x.withdrawnAt && !recorded && (
        <p className="field-hint">
          El registro anterior no conserva una copia del origen. Cuando existe trazado archivado, A
          señala su inicio; no se sustituye por la ubicación actual del almacén.
        </p>
      )}
      {selected?.steps?.length ? (
        <details className="details brigade-road-steps">
          <summary>Tramos del recorrido calculado</summary>
          <ol>
            {selected.steps
              .filter((step) => step.distance > 0)
              .map((step, index) => (
                <li key={index}>
                  <span>{step.name || 'Tramo sin nombre registrado'}</span>
                  <small>{Math.round(step.distance)} m</small>
                </li>
              ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}
