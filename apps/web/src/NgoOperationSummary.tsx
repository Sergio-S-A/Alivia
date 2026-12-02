import { useState } from 'react';
import type { Data, Dispatch, Request } from './types';
import { proposalOutcome } from './operation-guidance';
import { Link, LineItems, Meta, date } from './ui';
import DeliveryDestination from './DeliveryDestination';
import { CommunityDialog as NgoDialog } from './CommunityFeedback';
import { ngoMapContext } from './ngo-workflow';

export default function NgoOperationSummary({
  data,
  request,
  dispatch,
  state,
  warehouseId,
}: {
  data: Data;
  request: Request;
  dispatch?: Dispatch;
  state: string;
  warehouseId?: string;
}) {
  const [details, setDetails] = useState(false),
    [mapOpen, setMapOpen] = useState(!dispatch);
  const outcome = proposalOutcome(state);
  const currentProposal = outcome
    ? data.proposals.find((p) => p.requestId === request.id && p.state === 'PENDIENTE')
    : undefined;
  const relatedAssignment = outcome
    ? data.assignments.filter((a) => a.requestId === request.id).at(-1)
    : undefined;
  const { warehouse, origin, route } = ngoMapContext(data, warehouseId, dispatch);
  return (
    <section className="ngo-operation-summary" aria-label="Lugar y datos de la solicitud">
      {request.situation && !dispatch && <p className="ngo-situation">{request.situation}</p>}
      {dispatch ? (
        <details
          className="details"
          open={mapOpen}
          onToggle={(e) => setMapOpen(e.currentTarget.open)}
        >
          <summary>Ver mapa y lugar de entrega</summary>
          {mapOpen && (
            <DeliveryDestination
              data={data}
              operation={dispatch}
              route={route}
              origin={origin}
              originLabel={origin ? warehouse?.name : undefined}
              compact
              presentation="inline"
            />
          )}
        </details>
      ) : (
        <DeliveryDestination
          data={data}
          operation={request}
          route={route}
          origin={origin}
          originLabel={origin ? warehouse?.name : undefined}
          compact
          presentation="inline"
        />
      )}
      {warehouse && (
        <p className="ngo-origin">
          <span>Almacén de origen</span>
          <strong>{warehouse.name}</strong>
        </p>
      )}
      {currentProposal ? (
        <Link className="btn secondary" to={`/ong/propuestas/${currentProposal.id}`}>
          Responder solicitud vigente
        </Link>
      ) : (
        relatedAssignment && (
          <Link className="btn secondary" to={`/ong/asignaciones/${relatedAssignment.id}`}>
            Ver aporte confirmado
          </Link>
        )
      )}
      <button type="button" className="btn text" onClick={() => setDetails(true)}>
        Datos de la solicitud
      </button>
      {details && (
        <NgoDialog title={`Solicitud ${request.code}`} close={() => setDetails(false)}>
          <LineItems data={data} lines={request.lines} />
          <Meta
            items={[
              ['Enviada', date(request.createdAt)],
              ['Personas afectadas', request.population ?? 'Por confirmar'],
              ['Prioridad orientativa', request.priority],
            ]}
          />
          {request.justification && <p>{request.justification}</p>}
          {request.priorityAssessment?.reasons.map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
        </NgoDialog>
      )}
    </section>
  );
}
