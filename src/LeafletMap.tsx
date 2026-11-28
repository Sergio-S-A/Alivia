import { cachedRead } from './read-cache';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import L from 'leaflet';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import 'leaflet/dist/leaflet.css';
import './maps.css';
import type { Boundary, Commune, FloodMetadata, GeographicReference, Graph, Locality, MapConfig, NGO, Route, RouteScenario, TerritoryCatalog, Warehouse } from './types';
import type { ScenarioView } from './RouteScenarioMap';
import TerritoryBrowser from './TerritoryBrowser';
import MapTools, { useMapFullscreen } from './MapTools';
import MapFilters, { MapFilterGroup } from './MapFilters';
import MapEntityLocations from './MapEntityLocations';
import MapLegend from './MapLegend';
import { collectionPopup, popup } from './map-content';
import { isMapPosition } from './map-location';

const colors: Record<string, string> = { ALTO: '#b9444d', MEDIO: '#b98122', BAJO: '#298264', SIN_EVALUAR: '#647987' };
const risk: Record<string, string> = { ALTO: 'Riesgo alto', MEDIO: 'Riesgo medio', BAJO: 'Riesgo bajo', SIN_EVALUAR: 'Riesgo sin evaluar' };
export type MapRoute = { id: string; label: string; route?: Route; origin?: GeographicReference };
export type CommunityMapView = { statuses: Record<string, { label: string; color: string }>; legend: ReactNode };
export type Props = { communityView?: CommunityMapView; exercisePoint?: { reference: string; position: [number,number] }; config: MapConfig; communes: Commune[]; warehouses?: Warehouse[]; organization?: NGO; graph?: Graph | null; route?: Route; routes?: MapRoute[]; scenario?: RouteScenario; scenarioView?: ScenarioView; origin?: GeographicReference; selected?: string; onSelect?: (id: string) => void; onRouteSelect?: (id: string) => void; compact?: boolean; controls?: ReactNode; allowAll?: boolean; selectionCommunes?: Commune[]; showTerritoryBrowser?: boolean; references?: ReactNode; selectionContent?: ReactNode; participantView?: boolean; participantStatuses?: Record<string, { label: string; color: string }> };
type FloodProperties = { OBJECTID: number; ID: string; areaApproxM2: number; perimeterApproxM: number };
type FloodCollection = FeatureCollection<Polygon | MultiPolygon, FloodProperties> & { metadata: FloodMetadata };
const metric = (value: number) => new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 }).format(value);

export default function GeoMap({ config, communes, warehouses = [], organization, graph, route, routes = [], scenario, scenarioView = 'all', origin, selected, onSelect, onRouteSelect, compact = false, controls, allowAll = false, selectionCommunes = communes, showTerritoryBrowser = true, references, selectionContent, participantView = false, participantStatuses, exercisePoint, communityView }: Props) {
  const container = useRef<HTMLDivElement>(null), map = useRef<L.Map | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { fullscreen, toggle } = useMapFullscreen(frame);
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const overlays = useRef<L.LayerGroup | null>(null), areas = useRef<L.LayerGroup | null>(null), flood = useRef<L.LayerGroup | null>(null);
  const localities = useRef<L.LayerGroup | null>(null), facilities = useRef<L.LayerGroup | null>(null), tiles = useRef<L.TileLayer | null>(null);
  const collectionSites = useRef<L.LayerGroup | null>(null);
  const fitKey = useRef(''), select = useRef(onSelect), selectRoute = useRef(onRouteSelect);
  const focusedCommunity = useRef<string | undefined>(undefined);
  const markers = useRef<Record<string, L.Marker>>({}), localityMarkers = useRef<Record<string, L.CircleMarker>>({});
  const geographicKey = JSON.stringify({ exercisePoint, communes: communes.map(c => [c.id, c.name, c.position, c.risk, c.priority, c.priorityAssessment?.reasons, c.geography?.reference, c.geography?.source]), warehouses, organization, graph, route: route?.resource ?? route, routes: routes.map(r => [r.id, r.route?.resource ?? r.route, r.origin]), scenario: route?.resource ? undefined : scenario, scenarioView, origin, compact, participantView, participantStatuses, communityStatuses: communityView?.statuses });
  const warehouseKey = warehouses.map(w => w.id).join(',');
  const [boundaries, setBoundaries] = useState<FeatureCollection<MultiPolygon, Boundary> | null>(null);
  const [catalog, setCatalog] = useState<TerritoryCatalog | null>(null), [catalogError, setCatalogError] = useState(false);
  const [localityId, setLocalityId] = useState(''), [district, setDistrict] = useState('');
  const [loading, setLoading] = useState(true), [tileErrors, setTileErrors] = useState(0), [boundaryError, setBoundaryError] = useState(false);
  const [floodVisible, setFloodVisible] = useState(config.historicalFloodDefault !== false), [floodStatus, setFloodStatus] = useState('Cargando área inundada…'), [floodError, setFloodError] = useState(false);
  const [retry, setRetry] = useState(0);
  select.current = onSelect; selectRoute.current = onRouteSelect;

  function chooseLocality(locality: Locality) {
    setLocalityId(locality.id); setDistrict(locality.district);
    const instance = map.current;
    if (!instance || !locality.position) return;
    if (localities.current && !instance.hasLayer(localities.current)) instance.addLayer(localities.current);
    instance.setView(locality.position, 14, { animate: false });
    localityMarkers.current[locality.id]?.openPopup();
  }

  useEffect(() => {
    if (!container.current) return;
    // Immediate zoom avoids Leaflet's deferred transition callback after a route unmounts this map.
    const instance = L.map(container.current, { scrollWheelZoom: true, dragging: true, trackResize: false, zoomAnimation: false, minZoom: 2, maxZoom: 19, zoomSnap: .25, zoomDelta: .5, wheelPxPerZoomLevel: 100 });
    if (config.bounds) instance.fitBounds([[config.bounds[1], config.bounds[0]], [config.bounds[3], config.bounds[2]]]);
    else instance.setView([-9.2, -75], 5);
    instance.createPane('districtContext').style.zIndex = '320';
    instance.createPane('historicalFlood').style.zIndex = '340';
    const floodRenderer = L.canvas({ pane: 'historicalFlood', padding: .5 });
    const districtLayer = L.layerGroup(), floodLayer = L.layerGroup();
    if (config.historicalFloodDefault !== false) floodLayer.addTo(instance);
    setFloodVisible(config.historicalFloodDefault !== false);
    container.current.dataset.floodMode = config.historicalFloodDefault === false ? 'hidden' : 'loading';
    const localityLayer = L.layerGroup(), facilityLayer = L.layerGroup(), collectionLayer = L.layerGroup();
    collectionSites.current = collectionLayer;
    map.current = instance; overlays.current = L.layerGroup().addTo(instance); areas.current = districtLayer;
    setMapInstance(instance);
    flood.current = floodLayer; localities.current = localityLayer; facilities.current = facilityLayer; fitKey.current = '';
    const layer = L.tileLayer(config.tileUrl, { maxZoom: 19, attribution: config.attribution, updateWhenIdle: true, keepBuffer: 1, referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(instance);
    tiles.current = layer;
    layer.on('loading', () => setLoading(true)); layer.on('tileerror', () => setTileErrors(n => n + 1)); layer.on('load', () => setLoading(false));
    if (config.referenceLayers) L.control.layers({}, { 'Acopios documentados · sedes de referencia': collectionLayer, 'Área inundada · INDECI 2017': floodLayer, 'Localidades · INEI / CSV': localityLayer, 'Otras sedes de referencia · CSV': facilityLayer, 'Límites distritales · OSM': districtLayer }, { collapsed: true }).addTo(instance);
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(instance);
    const abort = new AbortController();
    if (config.referenceLayers) cachedRead<FeatureCollection<MultiPolygon, Boundary>>('/piura-districts.geojson', 3600000)
      .then(data => { if (abort.signal.aborted) return; setBoundaries(data); setBoundaryError(false); }).catch(e => { if (e.name !== 'AbortError') setBoundaryError(true); });
    if (config.referenceLayers) cachedRead<TerritoryCatalog>('/api/geography/catalog', 3600000)
      .then(data => { if (abort.signal.aborted) return; setCatalog(data); setCatalogError(false); }).catch(e => { if (e.name !== 'AbortError') setCatalogError(true); });
    let floodAbort: AbortController | null = null, timeout: ReturnType<typeof setTimeout>;
    async function loadFlood() {
      if (!instance.hasLayer(floodLayer)) return;
      floodAbort?.abort(); const request = new AbortController(); floodAbort = request;
      setFloodStatus('Actualizando área inundada…'); setFloodError(false);
      const started = performance.now();
      const b = instance.getBounds();
      const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(x => x.toFixed(6)).join(',');
      try {
        // Preserve whole polygons; reuse the existing raster overview at dense mobile extents.
        const limit = window.matchMedia('(max-width: 900px)').matches ? 1000 : 6000;
        const data = await cachedRead<FloodCollection>(`/api/geography/flood-2017?bbox=${encodeURIComponent(bbox)}&limit=${limit}`, 600000, request.signal);
        if (request.signal.aborted || !instance.hasLayer(floodLayer)) return;
        floodLayer.clearLayers();
        const renderStarted = performance.now();
        if (data.metadata.needsZoom && data.metadata.overview) {
          const [west, south, east, north] = data.metadata.extent;
          L.imageOverlay(`${data.metadata.overview.url}?contrast=2`, [[south, west], [north, east]], { pane: 'historicalFlood', alt: 'Área inundada en Piura · INDECI 2017' }).addTo(floodLayer);
        }
        const style: L.PolylineOptions = { renderer: floodRenderer, smoothFactor: 0, color: '#125ca5', weight: 1.25, fillColor: '#187dcc', fillOpacity: .58 };
        L.geoJSON(data, { pane: 'historicalFlood', style: () => style, onEachFeature: (feature, path) => {
          const p = feature.properties;
          path.bindTooltip(`Inundación 2017 · polígono ${p.OBJECTID}`, { sticky: true });
          const area = p.areaApproxM2 < 10000 ? `${metric(p.areaApproxM2)} m²` : `${metric(p.areaApproxM2 / 10000)} ha`;
          const perimeter = p.perimeterApproxM < 1000 ? `${metric(p.perimeterApproxM)} m` : `${metric(p.perimeterApproxM / 1000)} km`;
          // Standalone popup survives viewport reloads triggered by Leaflet auto-pan.
          path.on('click', (event: L.LeafletMouseEvent) => L.popup().setLatLng(event.latlng).setContent(popup(`Área inundada · ${p.OBJECTID}`, `Área aproximada del polígono completo: ${area}. Perímetro aproximado: ${perimeter}. Fuente: INDECI. El área inundada es distinta del límite de una comunidad.`, data.metadata.source, 'Fuente oficial INDECI')).openOn(instance));
        } }).addTo(floodLayer);
        setFloodStatus(data.metadata.needsZoom ? 'Vista general de 2017 · acerca para consultar polígonos' : data.features.length ? `${data.features.length} áreas inundadas en esta vista` : 'Sin polígonos de 2017 registrados en esta vista');
        if (container.current) { container.current.dataset.floodLoadMs = (performance.now() - started).toFixed(1); container.current.dataset.floodRenderMs = (performance.now() - renderStarted).toFixed(1); container.current.dataset.floodCount = String(data.features.length); container.current.dataset.floodNeedsZoom = String(Boolean(data.metadata.needsZoom)); container.current.dataset.floodMode = data.metadata.needsZoom ? 'overview' : 'vector'; }
      } catch (error) {
        if (!request.signal.aborted && (error as Error).name !== 'AbortError') { console.error('No se pudo cargar la geometría de inundación de 2017.', error); setFloodError(true); setFloodStatus('La capa de 2017 no pudo cargarse.'); if (container.current) { container.current.dataset.floodMode = 'error'; container.current.dataset.floodCount = '0'; } }
      }
    }
    function updateViewport() {
      if (container.current) { container.current.dataset.zoom = String(instance.getZoom()); container.current.dataset.center = instance.getCenter().toString(); }
      clearTimeout(timeout); timeout = setTimeout(loadFlood, 180);
    }
    instance.on('moveend', updateViewport);
    instance.on('overlayadd', event => { if ((event as L.LayersControlEvent).layer === floodLayer) { setFloodVisible(true); updateViewport(); } });
    instance.on('overlayremove', event => { if ((event as L.LayersControlEvent).layer === floodLayer) { floodAbort?.abort(); setFloodVisible(false); } });
    updateViewport();
    const resize = new ResizeObserver(() => {
      const center = instance.getCenter(), zoom = instance.getZoom();
      instance.invalidateSize({ pan: false, debounceMoveend: true });
      // Leaflet 1.9 supports reset; bypass its rounded pan offset when restoring the same center.
      const restoreView: L.ZoomPanOptions & { reset: boolean } = { animate: false, reset: true };
      instance.setView(center, zoom, restoreView);
    }); resize.observe(container.current);
    return () => { abort.abort(); floodAbort?.abort(); clearTimeout(timeout); resize.disconnect(); instance.remove(); map.current = null; overlays.current = null; areas.current = null; flood.current = null; localities.current = null; facilities.current = null; collectionSites.current = null; tiles.current = null; };
  }, [config.tileUrl, config.attribution, config.historicalFloodDefault, retry]);

  useEffect(() => {
    const layer = areas.current;
    if (!layer) return;
    layer.clearLayers();
    // Districts remain neutral context, never an affected community envelope.
    for (const feature of boundaries?.features ?? []) {
      const style: L.PolylineOptions = { smoothFactor: 0, color: '#647987', weight: 1.4, dashArray: '5 4', fillOpacity: .015 };
      L.geoJSON(feature, { pane: 'districtContext', style: () => style, onEachFeature: (_, path) => {
        path.bindTooltip(`${feature.properties.name} · límite administrativo`, { sticky: true });
        path.bindPopup(popup(feature.properties.name, 'Límite distrital OSM. No representa una comunidad ni el área inundada en 2017.', feature.properties.source));
      } }).addTo(layer);
    }
  }, [boundaries, retry]);

  useEffect(() => {
    const localityLayer = localities.current, facilityLayer = facilities.current;
    if (!localityLayer || !facilityLayer || !catalog) return;
    localityLayer.clearLayers(); facilityLayer.clearLayers(); collectionSites.current?.clearLayers(); localityMarkers.current = {};
    for (const locality of catalog.localities) {
      if (!locality.position) continue;
      const official = Boolean(locality.ineiCode);
      const marker = L.circleMarker(locality.position, { radius: 6, color: official ? '#1b576f' : '#71818a', weight: 2, fillColor: official ? '#eefaff' : '#ffffff', fillOpacity: 1 });
      marker.bindTooltip(`${locality.name} · ${locality.district} · ${official ? 'INEI 2017' : 'referencia CSV'}`, { direction: 'top' });
      marker.bindPopup(popup(locality.name, `${locality.district}, ${locality.province}. ${official ? `Código INEI ${locality.ineiCode}.` : 'Punto cartográfico CSV; validación oficial pendiente.'} Sin perímetro propio acreditado. Sin ficha operativa activa.`, locality.source));
      marker.on('click', () => { setLocalityId(locality.id); setDistrict(locality.district); });
      marker.addTo(localityLayer); localityMarkers.current[locality.id] = marker;
    }
    for (const facility of catalog.facilities) {
      const icon = L.divIcon({ className: 'geo-facility-wrap', html: '<span class="geo-facility">▣</span>', iconSize: [24, 24], iconAnchor: [12, 12] });
      const marker = L.marker(facility.position, { icon, title: `${facility.name}. Sede cartográfica; uso humanitario no acreditado.` })
        .bindTooltip(facility.name).bindPopup(popup(facility.name, `${facility.district}, ${facility.province}. Sede de referencia CSV. No acredita almacén, acopio o albergue activo. Consulta: ${facility.date}.`, facility.source)).addTo(facilityLayer);
      marker.getElement()?.setAttribute('aria-label', `${facility.name}. Sede de referencia; uso humanitario no acreditado.`);
    }
    for (const site of catalog.collectionSites ?? []) {
      if (warehouses.some(w => w.id === site.id)) continue;
      const marker = L.marker(site.position, { icon: L.divIcon({ className: 'geo-warehouse', html: '<span>▣</span>', iconSize: [30, 30] }), title: site.name })
        .bindTooltip(`${site.name} · sede real`).bindPopup(collectionPopup(site));
      marker.addTo(collectionSites.current!);
      marker.getElement()?.setAttribute('aria-label', `${site.name}. Sede real; actividad actual sin verificar.`);
    }
  }, [catalog, retry, warehouseKey]);

  useEffect(() => {
    const overlayStarted = performance.now();
    const instance = map.current, layer = overlays.current;
    if (!instance || !layer) return;
    layer.clearLayers(); markers.current = {};
    if (exercisePoint) {
      const label = document.createElement('span');
      label.textContent = `Escenario: ${exercisePoint.reference}`;
      L.circleMarker(exercisePoint.position, { radius: 10, color: '#943c25', weight: 3, fillColor: '#ffe4cf', fillOpacity: 1 })
        .bindTooltip(label).bindPopup(popup(exercisePoint.reference, 'Punto de referencia del caso. No delimita su área afectada.')).addTo(layer);
    }
    for (const c of communes) {
      const participant = participantStatuses?.[c.id];
      const reportStatus = communityView?.statuses[c.id];
      const color = reportStatus?.color ?? (participantView ? participant?.color ?? '#687f8b' : colors[c.risk] ?? '#087f9c');
      const icon = L.divIcon({ className: 'geo-pin-wrap', html: `<span class="geo-pin" style="--pin:${color}"><svg viewBox="0 0 20 20" width="17" height="17"><path d="M10 17s6-5.4 6-9A6 6 0 0 0 4 8c0 3.6 6 9 6 9Z" fill="none" stroke="white" stroke-width="1.8"/><circle cx="10" cy="8" r="2" fill="white"/></svg></span>`, iconSize: [30, 37], iconAnchor: [15, 33] });
      const label = communityView ? `${c.name}. ${reportStatus?.label ?? 'Sin reportes'}. Ver atención` : participantView ? `${c.name}. ${participant?.label ?? 'Participante'}. Seleccionar` : `${c.name}. Comunidad registrada. ${risk[c.risk]}. Seleccionar zona`;
      const marker = L.marker(c.position, { icon, title: label });
      marker.bindTooltip(participantView ? c.name : `${c.name} · comunidad`, { permanent: !communityView && !compact && c.id === selected, direction: 'right', className: 'map-label', offset: [14, -19] });
      if (!communityView) marker.bindPopup(popup(c.name, participantView ? participant?.label ?? 'Participante' : `${risk[c.risk]} · evaluación orientativa. Prioridad de atención: ${c.priority}. ${c.priorityAssessment?.reasons.join(' ') ?? ''} Referencia de destino: ${c.geography?.reference ?? c.zone}. El marcador identifica el destino reportado; no delimita el área afectada.`, c.geography?.source));
      marker.on('click', () => select.current?.(c.id)); marker.addTo(layer); markers.current[c.id] = marker;
      marker.getElement()?.setAttribute('aria-label', label);
    }
    for (const edge of scenario ? [] : graph?.edges ?? []) {
      if (edge.points) L.polyline(edge.points, { color: edge.blocked ? '#b9444d' : '#91a9b0', weight: edge.blocked ? 5 : 2, dashArray: edge.blocked ? '6 5' : undefined }).bindTooltip(edge.blocked ? 'Vía bloqueada' : 'Tramo vial OSM').addTo(layer);
    }
    for (const w of warehouses) {
      if (!isMapPosition(w.position) || w.ngoId === organization?.id) continue;
      const marker = L.marker(w.position, { icon: L.divIcon({ className: 'geo-warehouse', html: '<span>▣</span>', iconSize: [30, 30] }), title: w.name })
        .bindTooltip(w.name, { direction: 'top', className: 'map-label' }).bindPopup(w.geography ? collectionPopup(w.geography) : popup(w.name, 'Sin ubicación verificada.')).addTo(layer);
      marker.getElement()?.setAttribute('aria-label', `${w.name}. Centro de acopio.`);
    }
    const visibleRoutes = scenario ? [] : route ? [{ id: '', label: 'Recorrido del traslado', route }] : routes;
    const routeColors = ['#087f9c', '#6858a5', '#b06c2d', '#207c68'];
    visibleRoutes.forEach((item, i) => {
      if (item.origin) L.circleMarker(item.origin.position, { radius: 6, color: '#183540', weight: 2, fillColor: '#ffffff', fillOpacity: 1 }).bindPopup(collectionPopup(item.origin)).addTo(layer);
      if (!item.route?.available || item.route.points.length < 2) return;
      const line = L.polyline(item.route.points, { color: item.route.kind === 'alternative' ? '#207c68' : item.route.kind === 'normal' ? '#326baf' : routeColors[i % routeColors.length], weight: 5, opacity: .9 }).bindTooltip(`${item.label} · ${item.route.kind === 'alternative' ? 'alternativa' : 'recorrido normal'}`).addTo(layer);
      line.on('click', () => selectRoute.current?.(item.id));
      line.getElement()?.setAttribute('aria-label', `Ruta ${item.label}`);
    });
    const scenarioPoints: [number, number][] = [];
    if (scenario) {
      if (origin) L.circleMarker(origin.position, { radius: 8, color: '#183540', weight: 2, fillColor: '#ffffff', fillOpacity: 1 }).bindPopup(collectionPopup(origin)).addTo(layer);
      const draw = (points: [number, number][], label: string, kind: string, style: L.PolylineOptions) => {
        if (points.length < 2) return;
        scenarioPoints.push(...points);
        const line = L.polyline(points, style).bindTooltip(label, { sticky: true }).addTo(layer);
        line.getElement()?.setAttribute('aria-label', label); line.getElement()?.setAttribute('data-route-kind', kind);
      };
      if (scenario.normal && scenarioView !== 'alternative') draw(scenario.normal.points, 'Ruta normal de referencia · sin bloqueo', 'normal', { color: '#326baf', weight: 4, opacity: .8, dashArray: '8 6' });
      if (scenario.alternative && ['all', 'alternative'].includes(scenarioView)) draw(scenario.alternative.points, 'Ruta alternativa', 'alternative', { color: '#207c68', weight: 6, opacity: .9 });
      if (scenarioView !== 'normal') for (const closure of scenario.closures) {
        draw(closure.points, closure.name, 'blocked', { color: '#b9444d', weight: 9, opacity: 1, dashArray: '9 5' });
        L.circleMarker(closure.points[Math.floor(closure.points.length / 2)], { radius: 9, weight: 3, color: '#b9444d', fillColor: '#fff', fillOpacity: 1 }).bindTooltip(closure.name).bindPopup(popup(closure.name, `${closure.reason} ${closure.note}`, closure.source ?? undefined)).addTo(layer);
      }
      if (container.current) container.current.dataset.scenarioView = scenarioView;
    }
    const routePoints = scenario ? scenarioPoints : visibleRoutes.flatMap(item => item.route?.points ?? []);
    const key = `${communes.map(c => c.id).join(',')}|${route?.resource ?? JSON.stringify(routePoints)}|${scenarioView}|${JSON.stringify(exercisePoint)}`;
    if (key !== fitKey.current) {
      fitKey.current = key;
      const points = routePoints.length ? routePoints : [...communes.map(c => c.position), ...warehouses.map(w => w.position), ...(exercisePoint ? [exercisePoint.position] : [])].filter(isMapPosition);
      const bounds = points.length ? L.latLngBounds(points) : null;
      if (bounds?.isValid()) instance.fitBounds(bounds.pad(.08), { maxZoom: compact ? 14 : 12 });
    }
    if (container.current) { container.current.dataset.overlayRenderMs = (performance.now() - overlayStarted).toFixed(1); container.current.dataset.overlayDraws = String(Number(container.current.dataset.overlayDraws ?? 0) + 1); }
  }, [config.tileUrl, config.attribution, geographicKey, retry]);

  useEffect(() => {
    for (const [id, marker] of Object.entries(markers.current)) {
      marker.setZIndexOffset(id === selected ? 300 : 0);
      if (communityView) {
        marker.getElement()?.classList.toggle('attention-selected', id === selected);
        if (id === selected) marker.getElement()?.setAttribute('aria-current', 'true');
        else marker.getElement()?.removeAttribute('aria-current');
      }
      const tooltip = marker.getTooltip();
      if (tooltip) { tooltip.options.permanent = !communityView && !compact && id === selected && !(fullscreen && selectionContent); if (tooltip.options.permanent) marker.openTooltip(); else marker.closeTooltip(); }
    }
    if (communityView) {
      const marker = selected ? markers.current[selected] : undefined;
      if (marker && focusedCommunity.current !== selected && map.current && !map.current.getBounds().contains(marker.getLatLng())) map.current.panTo(marker.getLatLng(), { animate: false });
      if (!selected || marker) focusedCommunity.current = selected;
    }
  }, [selected, geographicKey, compact, retry, fullscreen, Boolean(selectionContent), Boolean(communityView)]);

  const details = <>
    <>{organization && <details className="map-reference-details"><summary>Mis ubicaciones</summary><MapEntityLocations map={mapInstance} organization={organization} warehouses={warehouses}/></details>}</>
    {config.referenceLayers && <details className="map-reference-details"><summary>Referencias y fuentes del mapa</summary>
      <span className="geography-layer-status" role="status">{floodVisible ? floodStatus : 'Capa de 2017 oculta'}</span>
      <p className="geography-history-note"><a href={catalog?.flood.source ?? 'https://geosinpad.indeci.gob.pe/indeci/rest/services/SIRAIM/SDE_areasInundadasPiura2017/MapServer/0'} target="_blank" rel="noopener noreferrer">INDECI · área inundada</a>. La ausencia de un polígono no garantiza una zona segura. Confirma la disponibilidad de las sedes antes de enviar ayuda.</p>
      {references}
      {showTerritoryBrowser && catalog && <TerritoryBrowser catalog={catalog} selected={localityId} district={district} compact={compact} onSelect={chooseLocality} onDistrict={value => { setDistrict(value); setLocalityId(''); }}/>}
    </details>}{!config.referenceLayers && references && <details className="map-reference-details"><summary>Fuente del recorrido</summary>{references}</details>}
  </>;

  const hasRoutes = Boolean(scenario?.normal?.available || route?.available || routes.some(r => r.route?.available) || graph?.edges.length);
  return <>
    <MapFilters controls={controls} fullscreen={fullscreen} frame={frame} details={<>
      {onSelect && (!communityView || selectionCommunes.length > 0) && <div className="map-filters"><MapFilterGroup title="Área de reporte"><label>Comunidad<select value={selected ?? ''} onChange={e => onSelect(e.target.value)}>{(allowAll || communityView) && <option value="">{communityView ? 'Todas' : 'Todas las áreas de reporte'}</option>}{selectionCommunes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></MapFilterGroup></div>}
      {fullscreen && details}
    </>}/>
    <div className="map-frame" ref={frame} role={fullscreen ? 'dialog' : undefined} aria-modal={fullscreen || undefined} aria-label={fullscreen ? 'Mapa en pantalla completa' : undefined}><div className={`leaflet-map ${compact ? 'compact' : ''}`} ref={container} aria-label={floodVisible ? 'Mapa de comunidades y referencia histórica de inundación de Piura en 2017' : 'Mapa de comunidades y operaciones'}/>
      <MapTools map={mapInstance} fullscreen={fullscreen} onToggleFullscreen={toggle}>
        {loading && <span className="map-loading" role="status">Cargando cartografía…</span>}
        {tileErrors > 0 && !loading && <div className="map-error" role="alert">Hay sectores sin cartografía.<button onClick={() => { setTileErrors(0); tiles.current?.redraw(); }}>Reintentar</button></div>}
        {(floodError || catalogError || boundaryError) && <div className="map-error" role="alert">{floodError ? 'Inundación 2017 no disponible.' : catalogError ? 'Localidades no disponibles.' : 'Límites no disponibles.'}<button onClick={() => setRetry(n => n + 1)}>Reintentar capas</button></div>}
      </MapTools>

      {communityView?.legend}{!participantView && (!communityView || hasRoutes) && <MapLegend communities={!communityView && communes.length > 0} unknownRisk={communes.some(c => c.risk === 'SIN_EVALUAR')} flood={floodVisible} routes={hasRoutes} organization={Boolean(organization)} normalDashed={Boolean(scenario)}/> }
      {fullscreen && selectionContent && <aside className="map-context-summary" aria-label="Selección del mapa" aria-live="polite">{selectionContent}</aside>}
    </div>
    {!fullscreen && details}
  </>;
}
