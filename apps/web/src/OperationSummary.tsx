import { hasConfirmedContribution, nextAction } from './operation-guidance';
export { nextAction } from './operation-guidance';
import { canBrigade } from './responder-permissions';
import DeliveryDestination from './DeliveryDestination';
import type { Data, Dispatch, Request } from './types';
import { Alert, Badge, Cell, Flow, Panel, Table, communeName, date, productName, unit } from './ui';

export default function OperationSummary({
  data,
  requestId,
  dispatch,
}: {
  data: Data;
  requestId: string;
  dispatch?: Dispatch;
}) {
  const request = data.requests.find((r) => r.id === requestId);
  const all = data.dispatches.filter((x) => x.requestId === requestId);
  const current =
    dispatch ??
    all.find(
      (x) => x.arrivedAt && !data.receipts.some((r) => r.dispatchId === x.id && r.final !== false),
    ) ??
    all.find((x) => ['INTERRUMPIDO', 'AUTORIZADO', 'EN_TRANSITO'].includes(x.state)) ??
    all.at(-1);
  const receipt = data.receipts.find((r) => r.dispatchId === current?.id),
    next = nextAction(data, current, requestId);
  const last = receipt
    ? `${receipt.final === false ? 'Conteo parcial registrado' : 'Recepción finalizada'} · ${date(receipt.confirmedAt)}`
    : current?.arrivedAt
      ? `Llegada registrada · ${date(current.arrivedAt)}`
      : current?.withdrawnAt
        ? `Retiro físico registrado · ${date(current.withdrawnAt)}`
        : current
          ? `Salida autorizada · ${date(current.createdAt)}`
          : hasConfirmedContribution(data, requestId)
            ? 'Aporte confirmado'
            : 'Necesidad registrada';
  return (
    <section className="operation-summary" aria-label="Seguimiento de la operación">
      <div className="operation-next">
        <div>
          <span className="eyebrow">
            {next.actor ? `Siguiente paso · ${next.actor}` : 'Resultado'}
          </span>
          <h2>{next.action}</h2>
          <p>{receipt && receipt.final !== false ? date(receipt.confirmedAt) : last}</p>
          {data.user.role !== 'DC' &&
            (data.user.role !== 'BRI' ||
              (canBrigade(data, 'transfers') && Boolean(next.actor))) && (
              <button
                type="button"
                className="btn text"
                onClick={() => {
                  const target =
                    document.getElementById('operation-prerequisite') ??
                    document.querySelector<HTMLElement>('#operation-primary:not(:disabled)') ??
                    document.getElementById('operation-action');
                  if (!target) return;
                  if (target instanceof HTMLDetailsElement) target.open = true;
                  let parent: HTMLElement | null = target.parentElement;
                  while (parent) {
                    if (parent instanceof HTMLDetailsElement) parent.open = true;
                    parent = parent.parentElement;
                  }
                  const focus = target.matches('input,button,select,textarea,a[href]')
                    ? target
                    : (target.querySelector<HTMLElement>(
                        'textarea,select,button:not(:disabled),input:not(:disabled)',
                      ) ??
                      target.querySelector<HTMLElement>('summary') ??
                      target);
                  if (
                    !focus.hasAttribute('tabindex') &&
                    !focus.matches('input,button,select,textarea,a[href],summary')
                  )
                    focus.tabIndex = -1;
                  focus.focus({ preventScroll: true });
                  target.scrollIntoView({ block: 'center', behavior: 'auto' });
                }}
              >
                {next.actor ? 'Ir al siguiente paso ↓' : 'Ver constancia ↓'}
              </button>
            )}
        </div>
        <Badge state={receipt?.state ?? current?.state ?? request?.state ?? 'PENDIENTE'} />
      </div>
      {request?.emergencyId && (
        <p className="operation-context">
          {data.emergencies.find((e) => e.id === request.emergencyId)?.name}
        </p>
      )}
      <details className="details operation-background">
        <summary>Datos de la solicitud</summary>
        <p>
          {communeName(data, current?.communeId ?? request?.communeId ?? '')} · {request?.code}
        </p>
        {request?.submittedBy && (
          <p>
            Enviada por {request.submittedBy.name} · {date(request.createdAt)}
          </p>
        )}
        {request?.destination && <DeliveryDestination data={data} operation={request} />}
      </details>
      {(current || hasConfirmedContribution(data, requestId)) && (
        <details className="details">
          <summary>Progreso de la entrega</summary>
          <Flow dispatch={current} receipt={receipt} />
        </details>
      )}
      {request?.balance && (
        <details className="operation-quantities">
          <summary>
            Productos y cantidades · {request.balance.length}{' '}
            {request.balance.length === 1 ? 'producto' : 'productos'}
          </summary>
          <OperationQuantities data={data} request={request} />
        </details>
      )}
      {current?.incidents?.slice(-1).map((i) => (
        <Alert key={i.id} tone="warning">
          <strong>Incidencia del traslado:</strong> {i.reason} · {i.location}
        </Alert>
      ))}
      {receipt?.state === 'CON_OBSERVACIONES' && (
        <Alert tone="warning">
          Hay diferencias de recepción. Consulta el conteo y su motivo antes de coordinar la
          reposición.
        </Alert>
      )}
    </section>
  );
}

export function OperationQuantities({ data, request }: { data: Data; request: Request }) {
  return (
    <Panel
      title="Atención de la necesidad"
      subtitle={
        data.user.role === 'ONG'
          ? 'Cantidad solicitada y avance de la atención.'
          : 'Pendiente: solicitado menos recibido conforme.'
      }
    >
      <Table
        columns={['Producto', 'Solicitado', 'Comprometido', 'Retirado', 'Conforme', 'Pendiente']}
      >
        {request.balance.map((b) => (
          <tr key={b.productId}>
            <Cell label="Producto">
              <strong>{productName(data, b.productId)}</strong>
              <small>{unit(data, b.productId)}</small>
            </Cell>
            <Cell label="Solicitado" className="numeric">
              {b.requested}
            </Cell>
            <Cell label="Comprometido" className="numeric">
              {b.approved}
            </Cell>
            <Cell label="Retirado" className="numeric">
              {b.withdrawn}
            </Cell>
            <Cell label="Conforme" className="numeric highlight">
              {b.received}
            </Cell>
            <Cell label="Pendiente" className="numeric">
              {b.unsatisfied}
              <small>{b.unassigned} sin asignar</small>
            </Cell>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}
