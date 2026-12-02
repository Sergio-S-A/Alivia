import { canNgo } from './ngo-permissions';
import { requestInContext } from './emergency-context';
import { useState } from 'react';
import type { Data } from './types';
import RouteScenarioMap from './RouteScenarioMap';
import CommunitySelection from './CommunitySelection';
import { Badge, Table, Cell, ActionLink, Empty, productName, unit } from './ui';

export function OngNeedsMap({ data }: { data: Data }) {
  const [selected, setSelected] = useState(data.communes[0]?.id ?? ''),
    [risk, setRisk] = useState(''),
    [expanded, setExpanded] = useState('');
  const active = data.requests.filter((r) => requestInContext(data, r));
  const eligible = data.communes.filter((c) => active.some((r) => r.communeId === c.id));
  const communes = eligible.filter((c) => !risk || c.risk === risk);
  const commune = communes.find((c) => c.id === selected) ?? communes[0];
  const requests = active.filter((r) => r.communeId === commune?.id);
  const reviewIds = new Set(
    requests.filter((r) => r.balance.some((line) => line.unassigned > 0)).map((r) => r.id),
  );
  const review = requests.filter((r) => reviewIds.has(r.id)),
    tracking = requests.filter((r) => !reviewIds.has(r.id));
  const scenario = data.geographicScenarios.find((s) => s.destinationId === commune?.id);
  const controls = (
    <details className="map-secondary-filter">
      <summary>Filtrar por riesgo territorial</summary>
      <label>
        Nivel de riesgo
        <select value={risk} onChange={(e) => setRisk(e.target.value)}>
          <option value="">Todos</option>
          <option value="ALTO">Alto</option>
          <option value="MEDIO">Medio</option>
          <option value="BAJO">Bajo</option>
          <option value="SIN_EVALUAR">Sin evaluar</option>
        </select>
      </label>
    </details>
  );
  const selection = commune ? (
    <>
      <strong>{commune.name}</strong>
      <span>
        {review.length}{' '}
        {review.length === 1 ? 'solicitud sin responder' : 'solicitudes sin responder'}
      </span>
      <span className="ngo-priority">Prioridad {commune.priority.toLowerCase()}</span>
    </>
  ) : risk ? (
    <>
      <strong>Sin solicitudes con este riesgo</strong>
      <button className="btn text" onClick={() => setRisk('')}>
        Quitar filtro de riesgo
      </button>
    </>
  ) : null;
  const row = (r: Data['requests'][number]) => {
    const assignment = data.assignments.filter((a) => a.requestId === r.id).at(-1);
    const target = reviewIds.has(r.id)
      ? `/ong/solicitudes/${r.id}`
      : assignment
        ? `/ong/asignaciones/${assignment.id}`
        : `/ong/solicitudes/${r.id}`;
    return (
      <article className="map-need-row" key={r.id}>
        <div className="map-need-heading">
          <button
            type="button"
            aria-label={`Ver detalle de ${r.code}`}
            aria-expanded={expanded === r.id}
            onClick={() => setExpanded(expanded === r.id ? '' : r.id)}
          >
            <strong>{r.code}</strong>
            <span>
              {r.lines
                .map(
                  (l) =>
                    `${l.quantity} ${productName(data, l.productId)} · ${unit(data, l.productId)}`,
                )
                .join(' · ')}
            </span>
          </button>
          <Badge state={r.state} />
        </div>
        {target && (
          <ActionLink to={target}>
            {reviewIds.has(r.id) && canNgo(data, 'contributions')
              ? 'Responder solicitud'
              : 'Ver solicitud'}
          </ActionLink>
        )}
        {expanded === r.id && (
          <div className="map-need-detail">
            <p>{r.situation}</p>
            <Table columns={['Producto', 'Solicitado', 'Sin asignar', 'Conforme']}>
              {r.balance.map((l) => (
                <tr key={l.productId}>
                  <Cell label="Producto">
                    {productName(data, l.productId)}
                    <small>{unit(data, l.productId)}</small>
                  </Cell>
                  <Cell label="Solicitado">{l.requested}</Cell>
                  <Cell label="Sin asignar">{l.unassigned}</Cell>
                  <Cell label="Conforme">{l.received}</Cell>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </article>
    );
  };
  return (
    <div className="operational-map-layout">
      <section className="operational-map-pane" aria-label="Ubicación de solicitudes">
        {eligible.length ? (
          <RouteScenarioMap
            controls={controls}
            config={data.map}
            communes={communes}
            warehouses={data.warehouses}
            organization={data.ngos.find((n) => n.id === data.user.entityId)}
            route={scenario?.route}
            origin={scenario?.origin}
            selected={commune?.id}
            onSelect={(id) => {
              setSelected(id);
              setExpanded('');
            }}
            selectionContent={selection}
          />
        ) : (
          <Empty title="No hay solicitudes vinculadas a tu ONG en esta selección" />
        )}
      </section>
      <section className="map-work-selection" aria-label="Solicitudes de la selección">
        {commune && (
          <>
            <label>
              Comunidad
              <select
                value={commune.id}
                onChange={(event) => {
                  setSelected(event.target.value);
                  setExpanded('');
                }}
              >
                {communes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <h2>
              {canNgo(data, 'contributions')
                ? 'Solicitudes sin responder'
                : 'Solicitudes de la ONG'}
            </h2>
            {review.length ? (
              review.map(row)
            ) : (
              <p className="empty-inline">No hay solicitudes sin responder para esta comunidad.</p>
            )}
            {tracking.length > 0 && (
              <details className="details">
                <summary>Seguimiento e historial · {tracking.length}</summary>
                {tracking.map(row)}
              </details>
            )}
            <details className="details">
              <summary>Evaluación territorial</summary>
              <CommunitySelection
                communes={communes}
                selected={commune.id}
                onSelect={setSelected}
                method={data.assessmentMethod}
              />
            </details>
          </>
        )}
        {!commune && risk && (
          <Empty
            title="No hay solicitudes con este riesgo"
            action={
              <button className="btn secondary" onClick={() => setRisk('')}>
                Quitar filtro de riesgo
              </button>
            }
          />
        )}
      </section>
    </div>
  );
}
