import { useState, type ReactNode } from 'react';
import type {
  Commune,
  GeographicReference,
  Graph,
  MapConfig,
  NGO,
  Route,
  Warehouse,
} from './types';
import GeoMap from './GeoMap';
import type { CommunityMapView } from './LeafletMap';
import { MapFilterGroup } from './MapFilters';

export type ScenarioView = 'all' | 'normal' | 'blocked' | 'alternative';
export default function RouteScenarioMap({
  config,
  communes,
  warehouses,
  organization,
  graph,
  route,
  origin,
  compact,
  selected,
  onSelect,
  controls,
  selectionContent,
  participantView,
  participantStatuses,
  exercisePoint,
  showTerritoryBrowser = true,
  communityView,
}: {
  config: MapConfig;
  communes: Commune[];
  warehouses?: Warehouse[];
  organization?: NGO;
  graph?: Graph | null;
  route?: Route;
  exercisePoint?: { reference: string; position: [number, number] };
  origin?: GeographicReference;
  compact?: boolean;
  selected?: string;
  onSelect?: (id: string) => void;
  controls?: ReactNode;
  selectionContent?: ReactNode;
  participantView?: boolean;
  participantStatuses?: Record<string, { label: string; color: string }>;
  showTerritoryBrowser?: boolean;
  communityView?: CommunityMapView;
}) {
  const [view, setView] = useState<ScenarioView>('all');
  const scenario = route?.scenario?.normal?.available ? route.scenario : undefined;
  const effective =
    (view === 'alternative' && !scenario?.alternative) ||
    (view === 'blocked' && !scenario?.affected)
      ? 'all'
      : view;
  const filters =
    scenario || controls ? (
      <>
        {controls}
        {scenario && (
          <MapFilterGroup title="Recorridos">
            <label>
              Comparar recorridos
              <select value={effective} onChange={(e) => setView(e.target.value as ScenarioView)}>
                <option value="all">Normal, bloqueo y alternativa</option>
                <option value="normal">Normal · sin bloqueo</option>
                <option value="blocked" disabled={!scenario.affected}>
                  Vía bloqueada
                </option>
                <option value="alternative" disabled={!scenario.alternative}>
                  Ruta alternativa
                </option>
              </select>
            </label>
            <span
              className={`route-availability ${route?.available ? 'available' : 'unavailable'}`}
            >
              {route?.available
                ? `Trazado de referencia: ${route.kind === 'alternative' ? 'alternativa' : 'normal'} · ${((route.distance ?? 0) / 1000).toFixed(1)} km`
                : 'Sin recorrido calculado'}
            </span>
          </MapFilterGroup>
        )}
      </>
    ) : undefined;
  const references = scenario && (
    <div className="route-source-content">
      <strong>Vías y accesos</strong>
      {scenario.closures.map((c) => (
        <p key={c.id}>
          <strong>{c.name}.</strong> {c.reason}
          {c.source && (
            <a href={c.source} target="_blank" rel="noopener noreferrer">
              Fuente del cierre
            </a>
          )}
        </p>
      ))}
      <p>
        <strong>Normal · {((scenario.normal?.distance ?? 0) / 1000).toFixed(1)} km:</strong>{' '}
        {scenario.normal?.roadNames?.join(' → ')}
      </p>
      {scenario.alternative && (
        <p>
          <strong>
            Alternativa · {((scenario.alternative.distance ?? 0) / 1000).toFixed(1)} km:
          </strong>{' '}
          {scenario.alternative.roadNames?.join(' → ')}
        </p>
      )}
      <p>
        El trazado precalculado no certifica transitabilidad. La brigada registra su verificación
        actual antes del traslado.
      </p>
    </div>
  );
  return (
    <>
      <GeoMap
        communityView={communityView}
        exercisePoint={exercisePoint}
        participantView={participantView}
        participantStatuses={participantStatuses}
        selectionContent={selectionContent}
        controls={filters}
        config={config}
        communes={communes}
        warehouses={warehouses}
        organization={organization}
        graph={graph}
        route={route}
        scenario={scenario}
        scenarioView={effective}
        origin={origin}
        compact={compact}
        selected={selected}
        onSelect={onSelect}
        showTerritoryBrowser={showTerritoryBrowser}
        references={references}
      />
      {scenario?.affected && (
        <p className="route-scenario-note">
          <strong>Vía bloqueada:</strong> {scenario.closures.map((c) => c.name).join(' · ')}
        </p>
      )}
    </>
  );
}
