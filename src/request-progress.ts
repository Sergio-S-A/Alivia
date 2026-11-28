import type { Data, Dispatch, Request } from './types';
import { hasConfirmedContribution } from './operation-guidance';

export function communityRequestStep(data: Data, request: Request, dispatch?: Dispatch) {
  const receipt = data.receipts.find(r => r.dispatchId === dispatch?.id);
  const representative = !data.communityAccessVersion || data.user.communityRole === 'REPRESENTATIVE';
  if (dispatch?.pendingReturn) return { title: 'Devolución por verificar', detail: 'La ONG debe revisar los productos devueltos.', tone: 'warning', deliveryAction: 'Ver entrega' };
  if (dispatch?.pendingHandoff) return { title: 'Cambio de brigada pendiente', detail: 'La brigada receptora debe aceptar el traslado.', tone: 'warning', deliveryAction: 'Ver entrega' };
  if (dispatch?.state === 'INTERRUMPIDO') return { title: 'Entrega detenida', detail: 'La brigada y la ONG deben resolver la incidencia.', tone: 'warning', deliveryAction: 'Ver entrega' };
  if (receipt?.final !== false && receipt?.state === 'CON_OBSERVACIONES') {
    const unresolved = receipt.lines.some(line => line.damaged + line.wrong + line.missing > 0 && !line.replacement);
    return { title: 'Entrega con diferencias', detail: !unresolved ? 'La ONG debe atender la reposición autorizada.' : representative ? 'Revisa el conteo y la reposición pendiente.' : 'El representante debe revisar las diferencias.', tone: 'warning', deliveryAction: 'Revisar entrega' };
  }
  if (request.state === 'ATENDIDA') return { title: 'Solicitud atendida', detail: 'Puedes consultar los documentos de la entrega.', tone: 'success', deliveryAction: dispatch ? 'Ver constancia' : undefined };
  if (dispatch?.state === 'LLEGADA_REGISTRADA' && (!receipt || receipt.final === false)) return { title: receipt ? 'Queda una entrega por contar' : 'La ayuda llegó', detail: representative ? 'Verifica las cantidades recibidas.' : 'El representante debe confirmar la recepción.', tone: 'action', deliveryAction: representative ? receipt ? 'Completar recepción' : 'Confirmar recepción' : 'Ver entrega' };
  if (dispatch?.state === 'EN_TRANSITO') return { title: 'Ayuda en camino', detail: 'La brigada debe registrar su llegada.', tone: 'normal', deliveryAction: 'Ver entrega' };
  if (dispatch?.state === 'AUTORIZADO') return { title: 'Entrega autorizada', detail: 'La brigada debe verificar la ruta y retirar los productos.', tone: 'normal', deliveryAction: 'Ver entrega' };
  if (hasConfirmedContribution(data, request.id, request))
    return { title: 'Aporte confirmado', detail: 'La ONG debe preparar los productos y autorizar la entrega.', tone: 'normal' };
  if (request.balance.some(b => b.received > 0)) return { title: 'Ayuda recibida parcialmente', detail: 'Quedan productos pendientes de atención.', tone: 'normal', deliveryAction: dispatch ? 'Ver entregas' : undefined };
  return { title: 'Pendiente de aporte', detail: 'Una ONG debe confirmar un aporte para iniciar la entrega.', tone: 'normal' };
}
