import type { Data, Dispatch } from './types';
import { canBrigade } from './responder-permissions';
export function needsAccessCheck(dispatch: Dispatch) {
  if (
    dispatch.routeVerificationExpiresAt &&
    ['AUTORIZADO', 'INTERRUMPIDO'].includes(dispatch.state) &&
    Date.parse(dispatch.routeVerificationExpiresAt) <= Date.now()
  )
    return true;
  return (
    dispatch.routeVerificationRequired ??
    (dispatch.routeVerification?.available === false ||
      (!dispatch.route?.available && !dispatch.routeVerification?.available))
  );
}

export function closedDispatch(data: Pick<Data, 'receipts'>, dispatch: Dispatch) {
  return (
    ['DEVUELTO', 'CONCILIADO', 'CANCELADO', 'RETIRO_IMPOSIBLE'].includes(dispatch.state) ||
    Boolean(
      data.receipts.some(
        (receipt) => receipt.dispatchId === dispatch.id && receipt.final !== false,
      ) && !dispatch.custody?.lines.some((line) => line.quantity > 0),
    )
  );
}
export function brigadeStatus(data: Pick<Data, 'receipts'>, dispatch: Dispatch) {
  const receipt = data.receipts.find((row) => row.dispatchId === dispatch.id),
    closed = closedDispatch(data, dispatch);
  if (dispatch.state === 'RETIRO_IMPOSIBLE')
    return {
      closed,
      label: 'Retiro no realizado',
      tone: 'warning',
      message: 'No se retiraron productos. La reserva de este aporte fue liberada.',
    };
  if (dispatch.state === 'CANCELADO')
    return {
      closed,
      label: 'Cancelado',
      tone: 'neutral',
      message: 'El traslado fue cancelado antes de retirar la ayuda.',
    };
  if (dispatch.state === 'DEVUELTO')
    return {
      closed,
      label: 'Devuelto',
      tone: 'neutral',
      message: 'La devolución física fue registrada por la ONG.',
    };
  if (dispatch.state === 'CONCILIADO')
    return {
      closed,
      label: 'Conciliado',
      tone: 'neutral',
      message: 'Las cantidades del traslado fueron conciliadas.',
    };
  if (closed)
    return {
      closed,
      label:
        receipt?.state === 'CON_OBSERVACIONES'
          ? 'Recepción con diferencias'
          : 'Recepción confirmada',
      tone: receipt?.state === 'CON_OBSERVACIONES' ? 'warning' : 'success',
      message: 'La comunidad confirmó la recepción y no queda carga bajo custodia.',
    };
  if (dispatch.pendingHandoff)
    return {
      closed,
      label: 'Transferencia pendiente',
      tone: 'warning',
      message: 'La brigada actual conserva la custodia hasta que la receptora acepte.',
    };
  if (dispatch.pendingReturn)
    return {
      closed,
      label: 'Devolución pendiente',
      tone: 'warning',
      message: 'La ONG debe comprobar y aceptar los productos devueltos.',
    };
  if (dispatch.state === 'INTERRUMPIDO')
    return {
      closed,
      label: 'Interrumpido',
      tone: 'warning',
      message:
        dispatch.incidents?.at(-1)?.reason ??
        'Resuelve la incidencia y revisa el acceso antes de reanudar.',
    };
  if (dispatch.preparationPending)
    return {
      closed,
      label: 'Esperando preparación',
      tone: 'neutral',
      message: 'La ONG debe confirmar la preparación actual antes de recoger.',
    };
  if (dispatch.state === 'AUTORIZADO')
    return {
      closed,
      label: 'Por recoger',
      tone: 'info',
      message: needsAccessCheck(dispatch)
        ? 'Comprueba el acceso y después revisa los productos por recoger.'
        : 'Revisa los productos y cantidades antes de confirmar el retiro.',
    };
  if (dispatch.state === 'EN_TRANSITO')
    return {
      closed,
      label: 'En camino',
      tone: 'info',
      message:
        'La carga está bajo custodia de tu brigada. Registra la llegada cuando alcances el destino.',
    };
  return {
    closed,
    label:
      receipt?.final === false
        ? 'Conteo parcial'
        : receipt
          ? 'Pendiente de conciliar'
          : 'Llegada registrada',
    tone: receipt ? 'warning' : 'info',
    message:
      receipt?.final === false
        ? 'La comunidad está completando el conteo de productos.'
        : receipt
          ? 'Revisa las diferencias y los productos que siguen bajo custodia.'
          : 'La comunidad debe verificar los productos y confirmar la recepción.',
  };
}

export function brigadeCargo(dispatch: Dispatch) {
  const authorized = dispatch.authorizedLines ?? dispatch.lines;
  return authorized.map((line) => ({
    productId: line.productId,
    authorized: line.quantity,
    withdrawn: dispatch.withdrawnAt
      ? (dispatch.lines.find((row) => row.productId === line.productId)?.quantity ?? 0)
      : 0,
    custody: dispatch.withdrawnAt
      ? (dispatch.custody?.lines.find((row) => row.productId === line.productId)?.quantity ?? 0)
      : 0,
  }));
}

export function brigadeTaskLabel(data: Data, dispatch: Dispatch) {
  if (closedDispatch(data, dispatch)) return 'Ver resultado';
  if (dispatch.preparationPending) return 'Consultar preparación';
  if (!canBrigade(data, 'transfers')) return 'Ver traslado';
  if (dispatch.pendingHandoff?.brigadeId === data.user.entityId) return 'Revisar transferencia';
  if (data.responderAccessVersion && dispatch.brigadeId !== data.user.entityId)
    return 'Ver traslado';
  if (dispatch.pendingHandoff) return 'Consultar transferencia';
  if (dispatch.pendingReturn) return 'Consultar devolución';
  if (dispatch.state === 'INTERRUMPIDO') return 'Revisar incidencia';
  if (dispatch.state === 'EN_TRANSITO') return 'Registrar llegada';
  if (dispatch.state === 'AUTORIZADO')
    return needsAccessCheck(dispatch) ? 'Comprobar acceso' : 'Registrar retiro';
  return 'Consultar custodia y entrega';
}
