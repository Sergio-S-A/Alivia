import { useEffect, useRef, useState, type ReactNode } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './maps.css';
import type {
  Commune,
  GeographicReference,
  Graph,
  MapConfig,
  NGO,
  Route,
  RouteScenario,
  Warehouse,
} from './types';
import type { ScenarioView } from './RouteScenarioMap';
import MapTools, { useMapFullscreen } from './MapTools';
import MapFilters, { MapFilterGroup } from './MapFilters';
import MapEntityLocations from './MapEntityLocations';
import MapLegend from './MapLegend';
import { collectionPopup, popup } from './map-content';
import { isMapPosition } from './map-location';

const colors: Record<string, string> = {
  ALTO: '#b9444d',
  MEDIO: '#b98122',
  BAJO: '#298264',
  SIN_EVALUAR: '#647987',
};
const risk: Record<string, string> = {
  ALTO: 'Riesgo alto',
  MEDIO: 'Riesgo medio',
  BAJO: 'Riesgo bajo',
  SIN_EVALUAR: 'Riesgo sin evaluar',
};
function textTooltip(text: string) {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
}
export type MapRoute = { id: string; label: string; route?: Route; origin?: GeographicReference };
export type CommunityMapView = {
  statuses: Record<string, { label: string; color: string }>;
  legend: ReactNode;
};
export type Props = {
  communityView?: CommunityMapView;
  exercisePoint?: { reference: string; position: [number, number] };
  config: MapConfig;
  communes: Commune[];
  warehouses?: Warehouse[];
  organization?: NGO;
  graph?: Graph | null;
  route?: Route;
  routes?: MapRoute[];
  scenario?: RouteScenario;
  scenarioView?: ScenarioView;
  origin?: GeographicReference;
  selected?: string;
  onSelect?: (id: string) => void;
  onRouteSelect?: (id: string) => void;
  compact?: boolean;
  controls?: ReactNode;
  allowAll?: boolean;
  selectionCommunes?: Commune[];
  showTerritoryBrowser?: boolean;
  references?: ReactNode;
  selectionContent?: ReactNode;
  participantView?: boolean;
  participantStatuses?: Record<string, { label: string; color: string }>;
};
export default function GeoMap({
  config,
  communes,
  warehouses = [],
  organization,
  graph,
  route,
  routes = [],
  scenario,
  scenarioView = 'all',
  origin,
  selected,
  onSelect,
  onRouteSelect,
  compact = false,
  controls,
  allowAll = false,
  selectionCommunes = communes,
  references,
  selectionContent,
  participantView = false,
  participantStatuses,
  exercisePoint,
  communityView,
}: Props) {
  const container = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { fullscreen, toggle } = useMapFullscreen(frame);
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const overlays = useRef<L.LayerGroup | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const fitKey = useRef(''),
    select = useRef(onSelect),
    selectRoute = useRef(onRouteSelect);
  const focusedCommunity = useRef<string | undefined>(undefined);
  const markers = useRef<Record<string, L.Marker>>({});
  const geographicKey = JSON.stringify({
    exercisePoint,
    communes: communes.map((c) => [
      c.id,
      c.name,
      c.position,
      c.risk,
      c.priority,
      c.priorityAssessment?.reasons,
      c.geography?.reference,
      c.geography?.source,
    ]),
    warehouses,
    organization,
    graph,
    route: route?.resource ?? route,
    routes: routes.map((r) => [r.id, r.route?.resource ?? r.route, r.origin]),
    scenario: route?.resource ? undefined : scenario,
    scenarioView,
    origin,
    compact,
    participantView,
    participantStatuses,
    communityStatuses: communityView?.statuses,
  });
  const [loading, setLoading] = useState(true),
    [tileErrors, setTileErrors] = useState(0);
  select.current = onSelect;
  selectRoute.current = onRouteSelect;

  useEffect(() => {
    if (!container.current) return;
    // Immediate zoom avoids Leaflet's deferred transition callback after a route unmounts this map.
    const instance = L.map(container.current, {
      scrollWheelZoom: true,
      dragging: true,
      trackResize: false,
      zoomAnimation: false,
      minZoom: 2,
      maxZoom: 19,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 100,
    });
    if (config.bounds)
      instance.fitBounds([
        [config.bounds[1], config.bounds[0]],
        [config.bounds[3], config.bounds[2]],
      ]);
    else instance.setView([-9.2, -75], 5);
    map.current = instance;
    overlays.current = L.layerGroup().addTo(instance);
    setMapInstance(instance);
    fitKey.current = '';
    const layer = L.tileLayer(config.tileUrl, {
      maxNativeZoom: 18,
      maxZoom: 19,
      detectRetina: false,
      attribution: config.attribution,
      updateWhenIdle: true,
      keepBuffer: 1,
      referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(instance);
    tiles.current = layer;
    layer.on('loading', () => setLoading(true));
    layer.on('tileerror', () => setTileErrors((n) => n + 1));
    layer.on('load', () => setLoading(false));
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(instance);
    function updateViewport() {
      if (container.current) {
        container.current.dataset.zoom = String(instance.getZoom());
        container.current.dataset.center = instance.getCenter().toString();
      }
    }
    instance.on('moveend', updateViewport);
    updateViewport();
    const resize = new ResizeObserver(() => {
      const center = instance.getCenter(),
        zoom = instance.getZoom();
      instance.invalidateSize({ pan: false, debounceMoveend: true });
      // Leaflet 1.9 supports reset; bypass its rounded pan offset when restoring the same center.
      const restoreView: L.ZoomPanOptions & { reset: boolean } = { animate: false, reset: true };
      instance.setView(center, zoom, restoreView);
    });
    resize.observe(container.current);
    return () => {
      resize.disconnect();
      instance.remove();
      map.current = null;
      overlays.current = null;
      tiles.current = null;
    };
  }, [config.tileUrl, config.attribution, config.bounds]);

  useEffect(() => {
    const overlayStarted = performance.now();
    const instance = map.current,
      layer = overlays.current;
    if (!instance || !layer) return;
    layer.clearLayers();
    markers.current = {};
    if (exercisePoint) {
      const label = document.createElement('span');
      label.textContent = `Escenario: ${exercisePoint.reference}`;
      L.circleMarker(exercisePoint.position, {
        radius: 10,
        color: '#943c25',
        weight: 3,
        fillColor: '#ffe4cf',
        fillOpacity: 1,
      })
        .bindTooltip(label)
        .bindPopup(
          popup(
            exercisePoint.reference,
            'Punto de referencia del caso. No delimita su área afectada.',
          ),
        )
        .addTo(layer);
    }
    for (const c of communes) {
      const participant = participantStatuses?.[c.id];
      const reportStatus = communityView?.statuses[c.id];
      const color =
        reportStatus?.color ??
        (participantView ? (participant?.color ?? '#687f8b') : (colors[c.risk] ?? '#087f9c'));
      const icon = L.divIcon({
        className: 'geo-pin-wrap',
        html: `<span class="geo-pin" style="--pin:${color}"><svg viewBox="0 0 20 20" width="17" height="17"><path d="M10 17s6-5.4 6-9A6 6 0 0 0 4 8c0 3.6 6 9 6 9Z" fill="none" stroke="white" stroke-width="1.8"/><circle cx="10" cy="8" r="2" fill="white"/></svg></span>`,
        iconSize: [30, 37],
        iconAnchor: [15, 33],
      });
      const label = communityView
        ? `${c.name}. ${reportStatus?.label ?? 'Sin reportes'}. Ver atención`
        : participantView
          ? `${c.name}. ${participant?.label ?? 'Participante'}. Seleccionar`
          : `${c.name}. Comunidad registrada. ${risk[c.risk]}. Seleccionar zona`;
      const marker = L.marker(c.position, { icon, title: label });
      marker.bindTooltip(textTooltip(participantView ? c.name : `${c.name} · comunidad`), {
        permanent: !communityView && !compact && c.id === selected,
        direction: 'right',
        className: 'map-label',
        offset: [14, -19],
      });
      if (!communityView)
        marker.bindPopup(
          popup(
            c.name,
            participantView
              ? (participant?.label ?? 'Participante')
              : `${risk[c.risk]} · evaluación orientativa. Prioridad de atención: ${c.priority}. ${c.priorityAssessment?.reasons.join(' ') ?? ''} Referencia de destino: ${c.geography?.reference ?? c.zone}. El marcador identifica el destino reportado; no delimita el área afectada.`,
            c.geography?.source,
          ),
        );
      marker.on('click', () => select.current?.(c.id));
      marker.addTo(layer);
      markers.current[c.id] = marker;
      marker.getElement()?.setAttribute('aria-label', label);
    }
    for (const edge of scenario ? [] : (graph?.edges ?? [])) {
      if (edge.points)
        L.polyline(edge.points, {
          color: edge.blocked ? '#b9444d' : '#91a9b0',
          weight: edge.blocked ? 5 : 2,
          dashArray: edge.blocked ? '6 5' : undefined,
        })
          .bindTooltip(textTooltip(edge.blocked ? 'Vía bloqueada' : 'Tramo vial OSM'))
          .addTo(layer);
    }
    for (const w of warehouses) {
      if (!isMapPosition(w.position) || w.ngoId === organization?.id) continue;
      const marker = L.marker(w.position, {
        icon: L.divIcon({ className: 'geo-warehouse', html: '<span>▣</span>', iconSize: [30, 30] }),
        title: w.name,
      })
        .bindTooltip(textTooltip(w.name), { direction: 'top', className: 'map-label' })
        .bindPopup(
          w.geography ? collectionPopup(w.geography) : popup(w.name, 'Sin ubicación verificada.'),
        )
        .addTo(layer);
      marker.getElement()?.setAttribute('aria-label', `${w.name}. Centro de acopio.`);
    }
    const visibleRoutes = scenario
      ? []
      : route
        ? [{ id: '', label: 'Recorrido del traslado', route }]
        : routes;
    const routeColors = ['#087f9c', '#6858a5', '#b06c2d', '#207c68'];
    visibleRoutes.forEach((item, i) => {
      if (item.origin)
        L.circleMarker(item.origin.position, {
          radius: 6,
          color: '#183540',
          weight: 2,
          fillColor: '#ffffff',
          fillOpacity: 1,
        })
          .bindPopup(collectionPopup(item.origin))
          .addTo(layer);
      if (!item.route?.available || item.route.points.length < 2) return;
      const line = L.polyline(item.route.points, {
        color:
          item.route.kind === 'alternative'
            ? '#207c68'
            : item.route.kind === 'normal'
              ? '#326baf'
              : routeColors[i % routeColors.length],
        weight: 5,
        opacity: 0.9,
      })
        .bindTooltip(
          textTooltip(
            `${item.label} · ${item.route.kind === 'alternative' ? 'alternativa' : 'recorrido normal'}`,
          ),
        )
        .addTo(layer);
      line.on('click', () => selectRoute.current?.(item.id));
      line.getElement()?.setAttribute('aria-label', `Ruta ${item.label}`);
    });
    const scenarioPoints: [number, number][] = [];
    if (scenario) {
      if (origin)
        L.circleMarker(origin.position, {
          radius: 8,
          color: '#183540',
          weight: 2,
          fillColor: '#ffffff',
          fillOpacity: 1,
        })
          .bindPopup(collectionPopup(origin))
          .addTo(layer);
      const draw = (
        points: [number, number][],
        label: string,
        kind: string,
        style: L.PolylineOptions,
      ) => {
        if (points.length < 2) return;
        scenarioPoints.push(...points);
        const line = L.polyline(points, style)
          .bindTooltip(textTooltip(label), { sticky: true })
          .addTo(layer);
        line.getElement()?.setAttribute('aria-label', label);
        line.getElement()?.setAttribute('data-route-kind', kind);
      };
      if (scenario.normal && scenarioView !== 'alternative')
        draw(scenario.normal.points, 'Ruta normal de referencia · sin bloqueo', 'normal', {
          color: '#326baf',
          weight: 4,
          opacity: 0.8,
          dashArray: '8 6',
        });
      if (scenario.alternative && ['all', 'alternative'].includes(scenarioView))
        draw(scenario.alternative.points, 'Ruta alternativa', 'alternative', {
          color: '#207c68',
          weight: 6,
          opacity: 0.9,
        });
      if (scenarioView !== 'normal')
        for (const closure of scenario.closures) {
          draw(closure.points, closure.name, 'blocked', {
            color: '#b9444d',
            weight: 9,
            opacity: 1,
            dashArray: '9 5',
          });
          L.circleMarker(closure.points[Math.floor(closure.points.length / 2)], {
            radius: 9,
            weight: 3,
            color: '#b9444d',
            fillColor: '#fff',
            fillOpacity: 1,
          })
            .bindTooltip(textTooltip(closure.name))
            .bindPopup(
              popup(closure.name, `${closure.reason} ${closure.note}`, closure.source ?? undefined),
            )
            .addTo(layer);
        }
      if (container.current) container.current.dataset.scenarioView = scenarioView;
    }
    const routePoints = scenario
      ? scenarioPoints
      : visibleRoutes.flatMap((item) => item.route?.points ?? []);
    const key = `${communes.map((c) => c.id).join(',')}|${route?.resource ?? JSON.stringify(routePoints)}|${scenarioView}|${JSON.stringify(exercisePoint)}`;
    if (key !== fitKey.current) {
      fitKey.current = key;
      const points = routePoints.length
        ? routePoints
        : [
            ...communes.map((c) => c.position),
            ...warehouses.map((w) => w.position),
            ...(exercisePoint ? [exercisePoint.position] : []),
          ].filter(isMapPosition);
      const bounds = points.length ? L.latLngBounds(points) : null;
      if (bounds?.isValid()) instance.fitBounds(bounds.pad(0.08), { maxZoom: compact ? 14 : 12 });
    }
    if (container.current) {
      container.current.dataset.overlayRenderMs = (performance.now() - overlayStarted).toFixed(1);
      container.current.dataset.overlayDraws = String(
        Number(container.current.dataset.overlayDraws ?? 0) + 1,
      );
    }
  }, [config.tileUrl, config.attribution, geographicKey]);

  useEffect(() => {
    for (const [id, marker] of Object.entries(markers.current)) {
      marker.setZIndexOffset(id === selected ? 300 : 0);
      if (communityView) {
        marker.getElement()?.classList.toggle('attention-selected', id === selected);
        if (id === selected) marker.getElement()?.setAttribute('aria-current', 'true');
        else marker.getElement()?.removeAttribute('aria-current');
      }
      const tooltip = marker.getTooltip();
      if (tooltip) {
        tooltip.options.permanent =
          !communityView && !compact && id === selected && !(fullscreen && selectionContent);
        if (tooltip.options.permanent) marker.openTooltip();
        else marker.closeTooltip();
      }
    }
    if (communityView) {
      const marker = selected ? markers.current[selected] : undefined;
      if (
        marker &&
        focusedCommunity.current !== selected &&
        map.current &&
        !map.current.getBounds().contains(marker.getLatLng())
      )
        map.current.panTo(marker.getLatLng(), { animate: false });
      if (!selected || marker) focusedCommunity.current = selected;
    }
  }, [
    selected,
    geographicKey,
    compact,
    fullscreen,
    Boolean(selectionContent),
    Boolean(communityView),
  ]);

  const details = (
    <>
      <>
        {organization && (
          <details className="map-reference-details">
            <summary>Mis ubicaciones</summary>
            <MapEntityLocations
              map={mapInstance}
              organization={organization}
              warehouses={warehouses}
            />
          </details>
        )}
      </>
      {references && (
        <details className="map-reference-details">
          <summary>Fuente del recorrido</summary>
          {references}
        </details>
      )}
    </>
  );

  const hasRoutes = Boolean(
    scenario?.normal?.available ||
    route?.available ||
    routes.some((r) => r.route?.available) ||
    graph?.edges.length,
  );
  return (
    <>
      <MapFilters
        controls={controls}
        fullscreen={fullscreen}
        frame={frame}
        details={
          <>
            {onSelect && (!communityView || selectionCommunes.length > 0) && (
              <div className="map-filters">
                <MapFilterGroup title="Área de reporte">
                  <label>
                    Comunidad
                    <select value={selected ?? ''} onChange={(e) => onSelect(e.target.value)}>
                      {(allowAll || communityView) && (
                        <option value="">
                          {communityView ? 'Todas' : 'Todas las áreas de reporte'}
                        </option>
                      )}
                      {selectionCommunes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </MapFilterGroup>
              </div>
            )}
            {fullscreen && details}
          </>
        }
      />
      <div
        className="map-frame"
        ref={frame}
        role={fullscreen ? 'dialog' : undefined}
        aria-modal={fullscreen || undefined}
        aria-label={fullscreen ? 'Mapa en pantalla completa' : undefined}
      >
        <div
          className={`leaflet-map ${compact ? 'compact' : ''}`}
          ref={container}
          aria-label="Mapa de comunidades y operaciones"
        />
        <MapTools map={mapInstance} fullscreen={fullscreen} onToggleFullscreen={toggle}>
          {loading && (
            <span className="map-loading" role="status">
              Cargando cartografía…
            </span>
          )}
          {tileErrors > 0 && !loading && (
            <div className="map-error" role="alert">
              Hay sectores sin cartografía.
              <button
                onClick={() => {
                  setTileErrors(0);
                  tiles.current?.redraw();
                }}
              >
                Reintentar
              </button>
            </div>
          )}
        </MapTools>

        {communityView?.legend}
        {!participantView && (!communityView || hasRoutes) && (
          <MapLegend
            communities={!communityView && communes.length > 0}
            unknownRisk={communes.some((c) => c.risk === 'SIN_EVALUAR')}
            routes={hasRoutes}
            organization={Boolean(organization)}
            normalDashed={Boolean(scenario)}
          />
        )}
        {fullscreen && selectionContent && (
          <aside className="map-context-summary" aria-label="Selección del mapa" aria-live="polite">
            {selectionContent}
          </aside>
        )}
      </div>
      {!fullscreen && details}
    </>
  );
}
