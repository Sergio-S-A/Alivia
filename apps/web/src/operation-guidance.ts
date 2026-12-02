import { needsAccessCheck } from './dispatch-guidance';
import type { Data, Dispatch, Request } from './types';

export function hasConfirmedContribution(
  data: Data,
  requestId?: string,
  request: Request | undefined = data.requests?.find((r) => r.id === requestId),
) {
  // Community and report projections omit private assignments, but retain coverage.
  return (
    data.assignments.some((a) => a.requestId === requestId && a.state === 'RESERVADA') ||
    Boolean(request?.balance?.some((line) => line.approvedNotReceived > 0))
  );
}

export function nextAction(data: Data, dispatch?: Dispatch, requestId?: string) {
  if (dispatch?.pendingHandoff)
    return { actor: 'Brigada receptora', action: 'Aceptar transferencia de custodia' };
  if (dispatch?.pendingReturn)
    return { actor: 'ONG de origen', action: 'Verificar y aceptar devolución física' };
  if (dispatch?.state === 'INTERRUMPIDO')
    return { actor: 'Brigada y ONG', action: 'Resolver la incidencia y definir la continuidad' };
  const request = data.requests.find((r) => r.id === requestId);
  const receipt = data.receipts.find((r) => r.dispatchId === dispatch?.id);
  if (receipt && receipt.final !== false) {
    if (receipt.state === 'CON_OBSERVACIONES') {
      const differences = receipt.lines.filter((l) => l.damaged + l.wrong + l.missing > 0);
      return differences.some((l) => !l.replacement)
        ? {
            actor: 'Comunidad',
            action: 'Revisar diferencias y autorizar reposición si corresponde',
          }
        : { actor: 'ONG', action: 'Consultar la atención de la reposición autorizada' };
    }
    return request?.balance?.some((b) => b.unsatisfied > 0)
      ? { actor: 'ONG', action: 'Atender el saldo pendiente de la necesidad' }
      : { actor: '', action: 'Recepción finalizada' };
  }
  if (dispatch?.state === 'LLEGADA_REGISTRADA')
    return {
      actor: 'Comunidad',
      action: receipt
        ? 'Completar el conteo pendiente'
        : 'Verificar productos y confirmar recepción',
    };
  if (dispatch?.state === 'EN_TRANSITO')
    return { actor: 'Brigada', action: 'Registrar llegada o incidencia del traslado' };
  if (dispatch?.preparationPending)
    return { actor: 'ONG', action: 'Confirmar la preparación actual antes del retiro' };
  if (dispatch?.state === 'AUTORIZADO')
    return {
      actor: 'Brigada',
      action: needsAccessCheck(dispatch)
        ? 'Comprobar el acceso antes del retiro'
        : 'Verificar la carga y registrar el retiro',
    };
  if (dispatch)
    return { actor: 'ONG y comunidad', action: 'Revisar el saldo pendiente de atención' };
  if (request?.state === 'ATENDIDA') return { actor: '', action: 'Solicitud atendida' };
  if (
    data.assignments.some(
      (a) => a.requestId === requestId && a.state === 'RESERVADA' && a.preparedAt,
    )
  )
    return { actor: 'Brigada', action: 'Elegir y asumir la ayuda preparada' };
  if (hasConfirmedContribution(data, requestId))
    return { actor: 'ONG', action: 'Preparar productos y dejarlos disponibles para brigadas' };
  if (request?.balance?.some((b) => b.received > 0))
    return { actor: 'ONG', action: 'Atender el saldo pendiente de la necesidad' };
  return { actor: 'ONG', action: 'Evaluar la necesidad y confirmar un aporte disponible' };
}

export function proposalOutcome(state: string) {
  const labels: Record<string, string> = {
    EXPIRADA: 'Propuesta vencida',
    RECHAZADA: 'Propuesta rechazada',
    INVALIDADA: 'Propuesta sin vigencia',
  };
  return labels[state] ? { actor: '', action: labels[state] } : null;
}
