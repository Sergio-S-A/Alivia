import EnvironmentNotice from './EnvironmentNotice';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Crosshair, Loader2, Maximize2, Minimize2, RefreshCw, X } from 'lucide-react';
import L from 'leaflet';
import { popup } from './map-content';
import { useDeviceLocation } from './LocationContext';
import { lockScroll } from './scroll-lock';

export function useMapFullscreen(container: RefObject<HTMLDivElement | null>) {
  const [fullscreen, setFullscreen] = useState(false);
  const target = useRef<HTMLElement | null>(null);
  const previous = useRef<{
    releaseScroll: () => void;
    focus: HTMLElement | null;
    x: number;
    y: number;
  } | null>(null);

  function restore() {
    target.current?.classList.remove('map-fullscreen');
    target.current = null;
    if (previous.current) {
      previous.current.releaseScroll();
      window.scrollTo(previous.current.x, previous.current.y);
      previous.current.focus?.focus({ preventScroll: true });
      previous.current = null;
    }
    setFullscreen(false);
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const element = target.current;
      if (!element) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        restore();
        return;
      }
      if (event.key !== 'Tab') return;
      const controls = [
        ...element.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((control) => control.getClientRects().length && !control.closest('[hidden]'));
      const first = controls[0],
        last = controls.at(-1);
      if (
        event.shiftKey &&
        (document.activeElement === first || !element.contains(document.activeElement))
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !element.contains(document.activeElement))
      ) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener('keydown', keydown, true);
    return () => {
      document.removeEventListener('keydown', keydown, true);
      restore();
    };
  }, []);

  function toggle() {
    if (target.current) {
      restore();
      return;
    }
    const element = container.current;
    if (!element) return;
    previous.current = {
      releaseScroll: lockScroll(document.body),
      focus: document.activeElement as HTMLElement | null,
      x: window.scrollX,
      y: window.scrollY,
    };
    target.current = element;
    element.classList.add('map-fullscreen');
    window.scrollTo(0, 0);
    setFullscreen(true);
    // Fill the app viewport consistently, including embedded and mobile browsers.
  }
  return { fullscreen, toggle };
}

export default function MapTools({
  map,
  fullscreen,
  onToggleFullscreen,
  children,
}: {
  map: L.Map | null;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  children?: ReactNode;
}) {
  const { location, locating, message, error, requestLocation, clearLocation } =
    useDeviceLocation();
  const centerAfterRequest = useRef(false);
  const [noticeHidden, setNoticeHidden] = useState(false);

  useEffect(() => {
    setNoticeHidden(false);
  }, [message]);

  useEffect(() => {
    if (!map || !location) return;
    const layer = L.layerGroup().addTo(map);
    L.circle(location.position, {
      radius: location.accuracy,
      color: '#326baf',
      weight: 1,
      fillOpacity: 0.08,
      interactive: false,
    }).addTo(layer);
    const captured = new Date(location.capturedAt).toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const marker = L.marker(location.position, {
      title: 'Tu ubicación actual · dispositivo',
      zIndexOffset: 1000,
      icon: L.divIcon({
        className: 'geo-device-location',
        html: '<span></span>',
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      }),
    })
      .bindTooltip('Tu ubicación actual · dispositivo', { direction: 'top' })
      .bindPopup(
        popup(
          'Tu ubicación actual',
          `Medición puntual a las ${captured}. Precisión aproximada: ${Math.round(location.accuracy)} m. El círculo indica la incertidumbre de la posición. No es la sede de tu ONG ni de un acopio; no se guarda en los registros.`,
        ),
      )
      .addTo(layer);
    marker.getElement()?.setAttribute('aria-label', 'Tu ubicación actual · dispositivo');
    marker.getElement()?.setAttribute('data-map-entity', 'device');
    if (centerAfterRequest.current) {
      map.setView(location.position, Math.max(map.getZoom(), 15), { animate: false });
      centerAfterRequest.current = false;
    }
    return () => {
      layer.remove();
    };
  }, [map, location]);

  function locate() {
    if (!map) return;
    if (location) map.setView(location.position, Math.max(map.getZoom(), 15), { animate: false });
    else {
      centerAfterRequest.current = true;
      void requestLocation();
    }
  }

  const notice =
    locating || error
      ? message
      : location
        ? `Tu ubicación · precisión ±${Math.round(location.accuracy)} m`
        : '';
  const fullscreenLabel = fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa';

  return (
    <>
      <div className="map-tools" role="group" aria-label="Controles del mapa">
        <button
          type="button"
          onClick={onToggleFullscreen}
          disabled={!map}
          aria-label={fullscreenLabel}
          aria-pressed={fullscreen}
          title={fullscreen ? 'Salir de pantalla completa · Escape' : fullscreenLabel}
        >
          {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
        <button
          type="button"
          onClick={locate}
          disabled={!map || locating}
          aria-label="Mi ubicación"
          title={location ? 'Centrar en mi ubicación' : 'Reintentar mi ubicación'}
        >
          {locating ? <Loader2 size={18} className="spin" /> : <Crosshair size={18} />}
        </button>
        {location && (
          <button
            type="button"
            onClick={() => void requestLocation()}
            disabled={locating}
            aria-label="Actualizar ubicación"
            title="Actualizar mi ubicación"
          >
            <RefreshCw size={17} />
          </button>
        )}
        {(location || locating) && (
          <button
            type="button"
            onClick={() => {
              centerAfterRequest.current = false;
              clearLocation();
            }}
            aria-label={locating ? 'Cancelar ubicación' : 'Borrar ubicación'}
            title={
              locating ? 'Cancelar la solicitud de ubicación' : 'Borrar mi ubicación de la sesión'
            }
          >
            <X size={17} />
          </button>
        )}
      </div>
      {fullscreen && <EnvironmentNotice map />}
      <div className="map-notices">
        {notice && !noticeHidden && (
          <div
            className={`map-location-status ${error ? 'error' : ''}`}
            role={error ? 'alert' : 'status'}
          >
            <span>{notice}</span>
            <button
              type="button"
              aria-label="Cerrar aviso de ubicación"
              onClick={() => setNoticeHidden(true)}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {children}
      </div>
    </>
  );
}
