import { useEffect, useRef } from 'react';
import { Building2, Warehouse as WarehouseIcon } from 'lucide-react';
import L from 'leaflet';
import type { NGO, Warehouse } from './types';
import { collectionPopup, popup } from './map-content';
import { isMapPosition } from './map-location';

function textTooltip(text: string) {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
}

export default function MapEntityLocations({
  map,
  organization,
  warehouses,
}: {
  map: L.Map | null;
  organization?: NGO;
  warehouses: Warehouse[];
}) {
  const registered = useRef<Record<string, L.Marker>>({});
  const owned = organization ? warehouses.filter((w) => w.ngoId === organization.id) : [];
  const entityKey = JSON.stringify({ organization, warehouses: owned });

  useEffect(() => {
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    registered.current = {};
    for (const warehouse of owned) {
      const point = warehouse.geography?.position ?? warehouse.position;
      if (!isMapPosition(point)) continue;
      const marker = L.marker(point, {
        title: `Tu centro de acopio: ${warehouse.name}`,
        zIndexOffset: 500,
        icon: L.divIcon({
          className: 'geo-owned-warehouse',
          html: '<span><svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M3 10 12 4l9 6v10H3Z M8 20v-7h8v7" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></span>',
          iconSize: [36, 36],
          iconAnchor: [18, 18],
        }),
      })
        .bindTooltip(textTooltip(`Tu acopio · ${warehouse.name}`), { direction: 'top' })
        .bindPopup(
          warehouse.geography
            ? collectionPopup(warehouse.geography)
            : popup(
                warehouse.name,
                `Centro de acopio vinculado a ${organization!.name}. Coordenadas registradas; fuente no indicada.`,
              ),
        )
        .addTo(layer);
      marker.getElement()?.setAttribute('aria-label', `Tu centro de acopio: ${warehouse.name}`);
      marker.getElement()?.setAttribute('data-map-entity', 'warehouse');
      marker.getElement()?.setAttribute('data-entity-id', warehouse.id);
      registered.current[warehouse.id] = marker;
    }
    if (organization && isMapPosition(organization.geography?.position)) {
      const marker = L.marker(organization.geography.position, {
        title: `Tu ONG: ${organization.name}`,
        zIndexOffset: 600,
        icon: L.divIcon({
          className: 'geo-organization',
          html: '<span><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 21V3h14v18M9 7h1m4 0h1M9 11h1m4 0h1M10 21v-6h4v6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></span>',
          iconSize: [36, 40],
          iconAnchor: [18, 40],
        }),
      })
        .bindTooltip(textTooltip(`Tu ONG · ${organization.name}`), { direction: 'top' })
        .bindPopup(
          popup(
            organization.name,
            `Sede registrada de tu ONG. ${organization.geography.reference}. ${organization.geography.address ?? ''} ${organization.geography.note ?? ''} Es independiente de tu ubicación actual y de los acopios.`,
            organization.geography.source,
          ),
        )
        .addTo(layer);
      marker.getElement()?.setAttribute('aria-label', `Tu ONG: ${organization.name}`);
      marker.getElement()?.setAttribute('data-map-entity', 'organization');
      marker.getElement()?.setAttribute('data-entity-id', organization.id);
      registered.current[organization.id] = marker;
    }
    return () => {
      layer.remove();
      registered.current = {};
    };
  }, [map, entityKey]);

  function focusEntity(id: string) {
    const marker = registered.current[id];
    if (!marker || !map) return;
    map.setView(marker.getLatLng(), 16, { animate: false });
    marker.openPopup();
    if (window.matchMedia('(max-width: 760px)').matches)
      map.getContainer().closest('.map-frame')?.scrollIntoView({ block: 'nearest' });
  }

  if (!organization) return null;
  return (
    <div className="map-identity" aria-label="Ubicaciones de tu entidad">
      <div>
        <Building2 size={16} className="organization-symbol" />
        <strong>Tu ONG: {organization.name}</strong>
        {isMapPosition(organization.geography?.position) ? (
          <button type="button" className="btn text" onClick={() => focusEntity(organization.id)}>
            Ver sede de mi ONG
          </button>
        ) : (
          <span>Sede sin coordenadas registradas</span>
        )}
      </div>
      {owned.length ? (
        owned.map((w) => (
          <div key={w.id}>
            <WarehouseIcon size={16} />
            <strong>Tu acopio: {w.name}</strong>
            {isMapPosition(w.geography?.position ?? w.position) ? (
              <button type="button" className="btn text" onClick={() => focusEntity(w.id)}>
                Ver mi acopio
              </button>
            ) : (
              <span>Sin coordenadas registradas</span>
            )}
          </div>
        ))
      ) : (
        <div>
          <WarehouseIcon size={16} />
          <span>Sin centro de acopio vinculado</span>
        </div>
      )}
    </div>
  );
}
