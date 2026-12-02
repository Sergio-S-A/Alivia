import type { Data, Dispatch, Request } from './types';
import { hasConfirmedContribution } from './operation-guidance';

export function communityRequestStep(data: Data, request: Request, dispatch?: Dispatch) {
  const receipt = data.receipts.find((r) => r.dispatchId === dispatch?.id);
  const representative =
    !data.communityAccessVersion || data.user.communityRole === 'REPRESENTATIVE';
  if (dispatch?.pendingReturn)
    return {
      title: 'Devolución por verificar',
      detail: 'La ONG debe revisar los productos devueltos.',
      tone: 'warning',
      deliveryAction: 'Ver entrega',
    };
  if (dispatch?.pendingHandoff)
    return {
      title: 'Cambio de brigada pendiente',
      detail: 'La brigada receptora debe aceptar el traslado.',
      tone: 'warning',
      deliveryAction: 'Ver entrega',
    };
  if (dispatch?.state === 'INTERRUMPIDO')
    return {
      title: 'Entrega detenida',
      detail: 'La brigada y la ONG deben resolver la incidencia.',
      tone: 'warning',
      deliveryAction: 'Ver entrega',
    };
  if (receipt?.final !== false && receipt?.state === 'CON_OBSERVACIONES') {
    const unresolved = receipt.lines.some(
      (line) => line.damaged + line.wrong + line.missing > 0 && !line.replacement,
    );
    return {
      title: 'Entrega con diferencias',
      detail: !unresolved
        ? 'La ONG debe atender la reposición autorizada.'
        : representative
          ? 'Revisa el conteo y la reposición pendiente.'
          : 'El representante debe revisar las diferencias.',
      tone: 'warning',
      deliveryAction: 'Revisar entrega',
    };
  }
  if (request.state === 'ATENDIDA')
    return {
      title: 'Solicitud atendida',
      detail: 'Puedes consultar los documentos de la entrega.',
      tone: 'success',
      deliveryAction: dispatch ? 'Ver constancia' : undefined,
    };
  if (dispatch?.state === 'LLEGADA_REGISTRADA' && (!receipt || receipt.final === false))
    return {
      title: receipt ? 'Queda una entrega por contar' : 'La ayuda llegó',
      detail: representative
        ? 'Verifica las cantidades recibidas.'
        : 'El representante debe confirmar la recepción.',
      tone: 'action',
      deliveryAction: representative
        ? receipt
          ? 'Completar recepción'
          : 'Confirmar recepción'
        : 'Ver entrega',
    };
  if (dispatch?.state === 'EN_TRANSITO')
    return {
      title: 'Ayuda en camino',
      detail: 'La brigada debe registrar su llegada.',
      tone: 'normal',
      deliveryAction: 'Ver entrega',
    };
  if (dispatch?.state === 'AUTORIZADO')
    return {
      title: 'Entrega autorizada',
      detail: 'La brigada debe verificar la ruta y retirar los productos.',
      tone: 'normal',
      deliveryAction: 'Ver entrega',
    };
  if (hasConfirmedContribution(data, request.id, request))
    return {
      title: 'Aporte confirmado',
      detail: 'La ONG debe preparar los productos y autorizar la entrega.',
      tone: 'normal',
    };
  if (request.balance.some((b) => b.received > 0))
    return {
      title: 'Ayuda recibida parcialmente',
      detail: 'Quedan productos pendientes de atención.',
      tone: 'normal',
      deliveryAction: dispatch ? 'Ver entregas' : undefined,
    };
  return {
    title: 'Pendiente de aporte',
    detail: 'Una ONG debe confirmar un aporte para iniciar la entrega.',
    tone: 'normal',
  };
}

export type RequestStageStatus = 'done' | 'current' | 'pending';
export interface RequestStage {
  key: 'registered' | 'committed' | 'prepared' | 'in_transit' | 'confirmed';
  label: string;
  status: RequestStageStatus;
}

/**
 * 5-step lifecycle tracker aligned with public `/rastrear`, so community members
 * can identify aid status at a glance without scrolling or opening disclosures.
 */
export function communityRequestStages(
  data: Data,
  request: Request,
  dispatch?: Dispatch,
): RequestStage[] {
  const receipt = data.receipts.find((r) => r.dispatchId === dispatch?.id);
  const activeDispatch =
    dispatch &&
    !['CANCELADO', 'RETIRO_IMPOSIBLE'].includes(dispatch.state) &&
    !(receipt && receipt.final !== false)
      ? dispatch
      : undefined;
  const allSatisfied =
    request.state === 'ATENDIDA' ||
    (request.balance.length > 0 && request.balance.every((b) => b.unsatisfied === 0));
  const hasPartialReceipt = !allSatisfied && request.balance.some((b) => b.received > 0);
  const hasUnassigned = request.balance.some((b) => b.unassigned > 0);
  const hasArrived =
    allSatisfied ||
    Boolean(activeDispatch?.arrivedAt || activeDispatch?.state === 'LLEGADA_REGISTRADA');
  const hasWithdrawn =
    hasArrived ||
    Boolean(
      activeDispatch?.withdrawnAt ||
      activeDispatch?.state === 'EN_TRANSITO' ||
      activeDispatch?.state === 'INTERRUMPIDO',
    );
  const isPrepared = hasWithdrawn || Boolean(activeDispatch && !activeDispatch.preparationPending);
  const hasActiveCommitment =
    isPrepared ||
    hasConfirmedContribution(data, request.id, request) ||
    request.balance.some((b) => b.approvedNotReceived > 0);

  if (hasPartialReceipt && !activeDispatch && !hasActiveCommitment && hasUnassigned) {
    return [
      { key: 'registered', label: 'Registrada', status: 'done' },
      { key: 'committed', label: 'Más aportes', status: 'current' },
      { key: 'prepared', label: 'Preparada', status: 'pending' },
      { key: 'in_transit', label: 'En camino', status: 'pending' },
      { key: 'confirmed', label: 'Parcial', status: 'pending' },
    ];
  }

  return [
    { key: 'registered', label: 'Registrada', status: 'done' },
    {
      key: 'committed',
      label: 'Aporte',
      status: hasActiveCommitment || allSatisfied ? 'done' : 'current',
    },
    {
      key: 'prepared',
      label: 'Preparada',
      status: isPrepared ? 'done' : hasActiveCommitment ? 'current' : 'pending',
    },
    {
      key: 'in_transit',
      label: 'En camino',
      status: hasArrived ? 'done' : isPrepared ? 'current' : 'pending',
    },
    {
      key: 'confirmed',
      label: hasPartialReceipt ? 'Parcial' : 'Recibida',
      status: allSatisfied ? 'done' : hasArrived ? 'current' : 'pending',
    },
  ];
}
