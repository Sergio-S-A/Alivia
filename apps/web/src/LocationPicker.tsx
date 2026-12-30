import EnvironmentNotice from './EnvironmentNotice';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useMapFullscreen } from './MapTools';
import { administrativeGeometry } from './administrative-cache';
import { useConstrainedNetwork } from './network-profile';
import { departmentLabel, formatAreaLabel } from './peru-departments';
import type { AdministrativeArea, MapConfig, MapContext, Point } from './types';

export default function LocationPicker({
  point,
  onPick,
  map: config,
  origin,
  path,
  context,
  administrativeArea,
  bounds,
  onReady,
  caption,
  territories,
  sites = [],
  selectedSiteId,
  onSiteSelect,
  exitFullscreenOnSiteSelect = false,
  focusKey,
  endpointLabels = false,
  fitKey = 0,
}: {
  point: Point | null;
  onPick?: (point: Point) => void;
  map: MapConfig;
  origin?: Point | null;
  path?: Point[];
  context?: MapContext;
  administrativeArea?: AdministrativeArea;
  bounds?: [number, number, number, number];
  caption?: ReactNode;
  territories?: AdministrativeArea[];
  sites?: { id: string; name: string; position: Point; active?: boolean }[];
  selectedSiteId?: string;
  onSiteSelect?: (id: string) => void;
  exitFullscreenOnSiteSelect?: boolean;
  focusKey?: string;
  onReady?: () => void;
  endpointLabels?: boolean;
  fitKey?: number;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const { fullscreen, toggle } = useMapFullscreen(frame);
  const constrainedNetwork = useConstrainedNetwork();
  const container = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    tilesLayer = useRef<L.TileLayer | null>(null),
    marker = useRef<L.CircleMarker | null>(null),
    pick = useRef(onPick);
  const routeLayer = useRef<L.LayerGroup | null>(null);
  const contextLayer = useRef<L.LayerGroup | null>(null);
  const pickedInMap = useRef(false),
    previousTerritory = useRef<string | undefined>(undefined),
    initialAreaFitted = useRef(false);
  const previousFocus = useRef<string | undefined>(undefined),
    siteSelect = useRef(onSiteSelect);
  const [territoryError, setTerritoryError] = useState(false);
  const [tilesLoading, setTilesLoading] = useState(true);
  const [tileErrors, setTileErrors] = useState(0);
  const [tilesSlow, setTilesSlow] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );
  const slowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialLayoutPending = useRef(false);
  const initialView = useRef({
    point,
    origin,
    path,
    context,
    bounds: bounds ?? administrativeArea?.bounds,
  });
  initialView.current = {
    point,
    origin,
    path,
    context,
    bounds: bounds ?? administrativeArea?.bounds,
  };
  const areas = territories ?? (administrativeArea ? [administrativeArea] : []);
  const districtCodes = areas
    .map((a) => a.districtCode)
    .filter(Boolean)
    .join('|');
  const territoryKey =
    areas.length > 1
      ? districtCodes
      : [
          administrativeArea?.departmentCode,
          administrativeArea?.provinceCode,
          administrativeArea?.districtCode,
        ]
          .filter(Boolean)
          .join(':');
  const territoryBounds = areas.length > 1 ? bounds : administrativeArea?.bounds;
  const territoryBoundsKey = territoryBounds?.join(',') ?? '';
  const pathSignature = JSON.stringify([origin, path ?? []]);
  pick.current = onPick;
  siteSelect.current = (id) => {
    // Restore the modal's scroll state before its parent closes on selection.
    if (exitFullscreenOnSiteSelect && fullscreen) toggle();
    onSiteSelect?.(id);
  };
  function armSlowTimer() {
    if (slowTimer.current) clearTimeout(slowTimer.current);
    slowTimer.current = setTimeout(() => setTilesSlow(true), 6000);
  }
  function clearSlowTimer() {
    if (slowTimer.current) {
      clearTimeout(slowTimer.current);
      slowTimer.current = null;
    }
  }
  function retryTiles() {
    setTileErrors(0);
    setTilesSlow(false);
    setTilesLoading(true);
    armSlowTimer();
    tilesLayer.current?.redraw();
  }
  useEffect(() => {
    initialLayoutPending.current =
      !container.current?.clientWidth || !container.current?.clientHeight;
    const initial = point ?? context?.position;
    const initialArea = territoryBounds ?? bounds ?? config.bounds;
    const initialMaxZoom =
      territoryBounds || bounds
        ? areas.length > 1 || administrativeArea?.districtCode
          ? 15
          : administrativeArea?.provinceCode
            ? 12
            : 9
        : undefined;
    const current = L.map(container.current!, {
      scrollWheelZoom: true,
      zoomAnimation: false,
    });
    if (initial) {
      current.setView(initial, 14, { animate: false });
      initialAreaFitted.current = false;
    } else if (initialArea) {
      current.fitBounds(
        [
          [initialArea[1], initialArea[0]],
          [initialArea[3], initialArea[2]],
        ],
        { padding: [16, 16], maxZoom: initialMaxZoom, animate: false },
      );
      initialAreaFitted.current = Boolean(territoryBounds);
    } else {
      current.setView([-9.2, -75], 5, { animate: false });
      initialAreaFitted.current = false;
    }
    const offlineAtMount = typeof navigator !== 'undefined' && navigator.onLine === false;
    setTilesLoading(!offlineAtMount && !initialLayoutPending.current);
    setTileErrors(0);
    setTilesSlow(offlineAtMount);
    if (!offlineAtMount && !initialLayoutPending.current) armSlowTimer();
    const tiles = L.tileLayer(config.tileUrl, {
      attribution: config.attribution,
      maxNativeZoom: 18,
      maxZoom: 19,
      detectRetina: false,
      updateWhenIdle: true,
      keepBuffer: constrainedNetwork ? 0 : 1,
      referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(current);
    tilesLayer.current = tiles;
    tiles.on('loading', () => {
      setTilesLoading(true);
      armSlowTimer();
    });
    tiles.on('load', () => {
      clearSlowTimer();
      setTilesLoading(false);
      setTilesSlow(false);
    });
    tiles.on('tileerror', () => {
      setTileErrors((count) => count + 1);
    });
    const onOffline = () => setTilesSlow(true);
    const onOnline = () => {
      setTileErrors(0);
      setTilesSlow(false);
      tiles.redraw();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    L.control
      .scale({ imperial: false, metric: true, position: 'bottomleft', maxWidth: 120 })
      .addTo(current);
    current.on('click', (event) => {
      if (!pick.current) return;
      pickedInMap.current = true;
      pick.current([+event.latlng.lat.toFixed(6), +event.latlng.lng.toFixed(6)]);
    });
    const describeView = () => {
      if (!container.current) return;
      const center = current.getCenter();
      container.current.dataset.centerLat = center.lat.toFixed(6);
      container.current.dataset.centerLng = center.lng.toFixed(6);
      container.current.dataset.zoom = String(current.getZoom());
    };
    current.on('moveend zoomend', describeView);
    describeView();
    map.current = current;
    routeLayer.current = L.layerGroup().addTo(current);
    contextLayer.current = L.layerGroup().addTo(current);
    const resize = new ResizeObserver(() => {
      const center = current.getCenter(),
        zoom = current.getZoom();
      current.invalidateSize({ pan: false });
      if (
        initialLayoutPending.current &&
        container.current?.clientWidth &&
        container.current?.clientHeight
      ) {
        // A native dialog is still hidden when child effects first run.
        // Fit once after it becomes measurable; later resizes preserve the user's view.
        initialLayoutPending.current = false;
        const view = initialView.current,
          points = [
            ...(view.origin ? [view.origin] : []),
            ...(view.path ?? []),
            ...(view.point ? [view.point] : []),
          ];
        if (points.length > 1)
          current.fitBounds(L.latLngBounds(points).pad(0.12), { maxZoom: 14, animate: false });
        else if (view.point ?? view.context?.position)
          current.setView(view.point ?? view.context!.position, 14, { animate: false });
        else {
          const area = view.bounds ?? config.bounds;
          if (area)
            current.fitBounds(
              [
                [area[1], area[0]],
                [area[3], area[2]],
              ],
              { animate: false },
            );
        }
      } else current.setView(center, zoom, { animate: false });
    });
    resize.observe(container.current!);
    if (onReady) {
      onReady();
      container.current?.focus({ preventScroll: true });
    }
    return () => {
      clearSlowTimer();
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      resize.disconnect();
      current.remove();
      map.current = null;
      tilesLayer.current = null;
      marker.current = null;
      contextLayer.current = null;
    };
    // Only tile configuration rebuilds the map. Form updates preserve the chosen view.
  }, [config.tileUrl, config.attribution]);
  useEffect(() => {
    if (!point && bounds && map.current)
      map.current.fitBounds(
        [
          [bounds[1], bounds[0]],
          [bounds[3], bounds[2]],
        ],
        { padding: [18, 18], maxZoom: 14 },
      );
  }, [config.tileUrl, config.attribution, bounds?.join(',')]);
  useEffect(() => {
    if (!contextLayer.current) return;
    contextLayer.current.clearLayers();
    const references: { id?: string; name: string; position: Point; active?: boolean }[] = [
      ...sites,
      ...(context ? [context] : []),
    ];
    for (const site of references) {
      if (site.id && site.id === selectedSiteId) continue;
      const label = document.createElement('span');
      label.textContent = site.name;
      L.circleMarker(site.position, {
        radius: 7,
        color: site.active === false ? '#71868f' : '#326baf',
        weight: 2,
        fillColor: '#fff',
        fillOpacity: 1,
        dashArray: site.active === false ? '3 3' : undefined,
        bubblingMouseEvents: false,
      })
        .bindTooltip(label)
        .on('click', (event) => {
          if (event.originalEvent) L.DomEvent.stopPropagation(event.originalEvent);
          if (site.id) siteSelect.current?.(site.id);
        })
        .addTo(contextLayer.current);
    }
  }, [
    config.tileUrl,
    config.attribution,
    context?.position[0],
    context?.position[1],
    context?.name,
    JSON.stringify(sites),
    selectedSiteId,
  ]);
  useEffect(() => {
    if (!map.current) return;
    if (!point) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    const inactive = sites.some((site) => site.id === selectedSiteId && site.active === false);
    const style = {
      radius: endpointLabels ? 14 : 9,
      color: '#fff',
      weight: 3,
      fillColor: inactive ? '#71868f' : '#197866',
      fillOpacity: 1,
      bubblingMouseEvents: false,
    };
    if (marker.current) marker.current.setLatLng(point).setStyle(style);
    else marker.current = L.circleMarker(point, style).addTo(map.current);
    if (endpointLabels && !marker.current.getTooltip())
      marker.current.bindTooltip('B', {
        permanent: true,
        direction: 'center',
        className: 'route-endpoint-label endpoint-b',
      });
    if (!pickedInMap.current && (focusKey === undefined || previousFocus.current !== focusKey))
      map.current.setView(point, Math.max(map.current.getZoom(), 14));
    previousFocus.current = focusKey;
    pickedInMap.current = false;
  }, [
    config.tileUrl,
    config.attribution,
    point?.[0],
    point?.[1],
    focusKey,
    endpointLabels,
    selectedSiteId,
    sites.find((site) => site.id === selectedSiteId)?.active,
  ]);
  useEffect(() => {
    if (!map.current || !routeLayer.current || !point) return;
    routeLayer.current.eachLayer((layer) => layer.unbindTooltip());
    routeLayer.current.clearLayers();
    if (origin)
      L.circleMarker(origin, {
        radius: endpointLabels ? 14 : 7,
        color: '#183540',
        fillColor: '#fff',
        fillOpacity: 1,
      })
        .bindTooltip(
          endpointLabels ? 'A' : 'Origen de referencia',
          endpointLabels
            ? { permanent: true, direction: 'center', className: 'route-endpoint-label endpoint-a' }
            : {},
        )
        .addTo(routeLayer.current);
    if (path && path.length > 1)
      L.polyline(path, { color: '#087f9c', weight: 4 })
        .bindTooltip('Trazado de referencia')
        .addTo(routeLayer.current);
    const points = [...(origin ? [origin] : []), ...(path ?? []), point];
    if (points.length > 1) map.current.fitBounds(L.latLngBounds(points).pad(0.12), { maxZoom: 14 });
  }, [point?.[0], point?.[1], pathSignature, fitKey, endpointLabels]);
  useEffect(() => {
    const current = map.current;
    if (!current) return;
    const changed =
      previousTerritory.current !== undefined && previousTerritory.current !== territoryKey;
    previousTerritory.current = territoryKey;
    if (focusKey !== undefined) return;
    if (territoryBounds && ((!point && !context && !initialAreaFitted.current) || changed)) {
      initialAreaFitted.current = false;
      const [west, south, east, north] = territoryBounds;
      const maxZoom =
        areas.length > 1 || administrativeArea?.districtCode
          ? 15
          : administrativeArea?.provinceCode
            ? 12
            : 9;
      current.fitBounds(
        [
          [south, west],
          [north, east],
        ],
        { padding: [16, 16], maxZoom },
      );
    } else if (changed && !territoryKey && !point && !context && config.bounds) {
      current.fitBounds(
        [
          [config.bounds[1], config.bounds[0]],
          [config.bounds[3], config.bounds[2]],
        ],
        { padding: [16, 16] },
      );
    }
  }, [config.tileUrl, config.attribution, territoryKey, territoryBoundsKey]);
  useEffect(() => {
    const current = map.current;
    setTerritoryError(false);
    if (!current || !districtCodes) return;
    let active = true;
    const layer = L.layerGroup().addTo(current);
    Promise.all(areas.filter((a) => a.districtCode).map(administrativeGeometry))
      .then((collections) => {
        if (active)
          for (const geometry of collections)
            L.geoJSON(geometry, {
              interactive: false,
              style: { color: '#326baf', weight: 1.5, fillOpacity: 0.025, dashArray: '5 4' },
              renderer: L.canvas(),
            } as L.GeoJSONOptions).addTo(layer);
      })
      .catch(() => {
        if (active) setTerritoryError(true);
      });
    return () => {
      active = false;
      layer.remove();
    };
  }, [config.tileUrl, config.attribution, districtCodes]);
  return (
    <div
      className="location-picker-frame"
      ref={frame}
      role={fullscreen ? 'dialog' : undefined}
      aria-modal={fullscreen || undefined}
      aria-label={fullscreen ? 'Mapa de ubicación en pantalla completa' : undefined}
    >
      <div
        className="location-picker"
        ref={container}
        aria-label={
          onPick
            ? 'Mapa para seleccionar el punto. También puedes usar los campos de coordenadas.'
            : 'Ubicación declarada'
        }
      />
      {(administrativeArea?.districtCode ||
        administrativeArea?.provinceCode ||
        administrativeArea?.departmentCode) && (
        <span className="location-territory-label">
          {territoryError && administrativeArea?.districtCode
            ? 'Límite de referencia no disponible'
            : areas.length > 1
              ? `${areas.length} distritos`
              : administrativeArea?.districtCode
                ? formatAreaLabel(administrativeArea) ||
                  `Distrito: ${administrativeArea.districtName ?? administrativeArea.districtCode}`
                : administrativeArea?.provinceCode
                  ? `Provincia: ${administrativeArea.provinceName ?? administrativeArea.provinceCode}`
                  : `Departamento: ${departmentLabel(administrativeArea.departmentCode, administrativeArea.departmentName) || administrativeArea.departmentCode}`}
        </span>
      )}
      {tilesLoading && !tilesSlow && tileErrors === 0 && (
        <span className="location-tile-loading" aria-hidden="true">
          Cargando mapa base…
        </span>
      )}
      {(tilesSlow || tileErrors > 0) && (
        <div className="location-tile-status" role="status" aria-live="polite">
          <span>
            Mapa base lento o sin conexión — el límite del distrito y el marcador siguen activos.
          </span>
          <button type="button" className="location-tile-retry" onClick={retryTiles}>
            Reintentar
          </button>
        </div>
      )}
      {fullscreen && <EnvironmentNotice map />}
      {fullscreen && caption && (
        <aside className="map-context-summary" aria-label="Ubicación seleccionada">
          {caption}
        </aside>
      )}
      <button
        type="button"
        className="location-fullscreen"
        onClick={toggle}
        aria-pressed={fullscreen}
        aria-label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
        title={fullscreen ? 'Salir de pantalla completa · Escape' : 'Pantalla completa'}
      >
        {fullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
      </button>
    </div>
  );
}
