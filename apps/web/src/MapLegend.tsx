import { Building2, Warehouse } from 'lucide-react';

export default function MapLegend({
  communities,
  routes,
  organization,
  normalDashed,
  unknownRisk = false,
}: {
  communities: boolean;
  routes: boolean;
  organization: boolean;
  normalDashed: boolean;
  unknownRisk?: boolean;
}) {
  return (
    <details className="map-key" aria-label="Leyenda del mapa">
      <summary>Leyenda</summary>
      {communities && (
        <div className="map-key-row">
          <strong>Riesgo estimado</strong>
          <span>
            <i className="legend-dot red" />
            Alto
          </span>
          <span>
            <i className="legend-dot amber" />
            Medio
          </span>
          <span>
            <i className="legend-dot green" />
            Bajo
          </span>
          {unknownRisk && (
            <span>
              <i className="legend-dot" style={{ background: '#647987' }} />
              Sin evaluar
            </span>
          )}
        </div>
      )}
      {routes && (
        <div className="map-key-row">
          <strong>Rutas</strong>
          <span>
            <i className={`legend-line blue ${normalDashed ? 'dashed' : ''}`} />
            Normal
          </span>
          <span>
            <i className="legend-line red dashed" />
            Vía bloqueada
          </span>
          <span>
            <i className="legend-line green" />
            Alternativa
          </span>
        </div>
      )}
      <div className="map-key-row map-key-geography">
        {!organization && (
          <span>
            <i className="legend-device" />
            Tu ubicación actual
          </span>
        )}
      </div>
      {organization && (
        <div className="map-key-row">
          <span className="legend-owned">
            <Warehouse size={13} />
            Tu acopio
          </span>
          <span className="legend-organization">
            <Building2 size={13} />
            Tu ONG
          </span>
          <span>
            <i className="legend-device" />
            Tu ubicación actual
          </span>
        </div>
      )}
    </details>
  );
}
