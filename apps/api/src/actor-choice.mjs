import { assignmentNeedsPreparation } from '@alivia/contracts/assignment-state.mjs';
import {
  audit,
  balance,
  code,
  effectiveCommitment,
  fail,
  id,
  now,
  owned,
  requireRole,
  reserveLots,
  stock,
  validLines,
} from './domain-core.mjs';
import { isOpenRequest } from './community-access.mjs';
import { eligibleBrigade } from './responder-access.mjs';
import { replacementLinks } from './requests.mjs';
import { reservationIssues } from './inventory.mjs';

export const actorChoiceCommands = new Set([
  'COMMIT_SUPPORT',
  'PREPARE_DELIVERY',
  'CLAIM_DELIVERY',
]);
export function availablePickup(d, assignment) {
  const dispatch = d.dispatches.find((x) => x.assignmentId === assignment.id);
  return (
    (assignment.state === 'RESERVADA' && Boolean(assignment.preparedAt)) ||
    (assignment.state === 'SALIDA_AUTORIZADA' &&
      ['AUTORIZADO', 'INTERRUMPIDO'].includes(dispatch?.state) &&
      !dispatch.withdrawnAt &&
      !dispatch.acceptedAt)
  );
}
function checkReservation(d, assignment) {
  if (reservationIssues(d, assignment).length)
    fail('La reserva no es utilizable. La ONG debe revisar los productos.', 409);
  if (d.warehouses.find((w) => w.id === assignment.warehouseId)?.active === false)
    fail('El almacén está desactivado.', 409);
  const request = d.requests.find((r) => r.id === assignment.requestId);
  if (
    !request ||
    (request.emergencyId != null &&
      !d.emergencies.some(
        (e) => e.id === request.emergencyId && ['ACTIVA', 'CONCILIACION'].includes(e.state),
      ))
  )
    fail('La emergencia ya finalizó.', 409);
  return request;
}

export function executeActorChoice(d, user, type, body) {
  if (type === 'COMMIT_SUPPORT') {
    requireRole(user, 'ONG');
    const request = d.requests.find((r) => r.id === body.id);
    if (!request) fail('Solicitud no disponible.', 404);
    if (!isOpenRequest(d, request)) fail('La solicitud ya no admite nuevos aportes.', 409);
    if (request.version !== body.version)
      fail('La solicitud cambió. Revisa las cantidades actuales.', 409);
    const warehouse = owned(d.warehouses, body.warehouseId, user, 'ngoId');
    if (warehouse.active === false) fail('Selecciona un almacén habilitado.', 409);
    validLines(d, body.lines);
    const needs = balance(d, request);
    for (const [i, line] of body.lines.entries()) {
      const need = needs.find((l) => l.productId === line.productId),
        inventory = stock(d, user.entityId, line.productId, warehouse.id);
      const committed = d.assignments
        .filter((a) => a.ngoId === user.entityId && a.requestId === request.id)
        .reduce((n, a) => n + effectiveCommitment(d, a, line.productId), 0);
      const cap = inventory.cap === null ? Infinity : Math.max(0, inventory.cap - committed);
      if (
        !need ||
        line.quantity > need.unassigned ||
        line.quantity > inventory.available ||
        line.quantity > cap
      )
        fail(
          'La cantidad supera la necesidad pendiente, el inventario disponible o el tope de la ONG.',
          409,
          {
            [`lines.${i}.quantity`]: 'Revisa el saldo, la disponibilidad y el tope por solicitud.',
          },
        );
    }
    const proposal = {
      id: id(),
      code: code('PROP', d.proposals),
      requestId: request.id,
      ngoId: user.entityId,
      warehouseId: warehouse.id,
      lines: structuredClone(body.lines),
      state: 'APROBADA',
      source: 'ELECCION_ONG',
      createdAt: now(),
      decidedAt: now(),
      requestVersion: request.version,
    };
    const assignment = {
      id: id(),
      code: code('ASIG', d.assignments),
      proposalId: proposal.id,
      requestId: request.id,
      ngoId: user.entityId,
      warehouseId: warehouse.id,
      state: 'RESERVADA',
      createdAt: now(),
      lines: body.lines.map((line) => ({
        ...line,
        allocations: reserveLots(d, user.entityId, line.productId, line.quantity, warehouse.id),
        replacementLinks: replacementLinks(d, request.id, line.productId, line.quantity),
      })),
    };
    proposal.assignmentId = assignment.id;
    d.proposals.push(proposal);
    d.assignments.push(assignment);
    d.inventoryRevision++;
    audit(d, user, 'APORTE_ELEGIDO_Y_RESERVADO', assignment.id, {
      requestId: request.id,
      warehouseId: warehouse.id,
      lines: body.lines,
    });
    return {
      id: assignment.id,
      message: 'Aporte confirmado y reservado. Falta prepararlo para el recojo.',
    };
  }
  if (type === 'PREPARE_DELIVERY') {
    requireRole(user, 'ONG');
    const assignment = owned(d.assignments, body.id, user, 'ngoId');
    if (
      !assignmentNeedsPreparation(assignment) ||
      d.dispatches.some((x) => x.assignmentId === assignment.id && x.withdrawnAt)
    )
      fail('Este aporte ya fue preparado o asumido.', 409);
    if ((assignment.preparationVersion ?? 0) !== body.version)
      fail('La carga cambió. Revisa de nuevo la preparación.', 409);
    if (body.confirmed !== true) fail('Confirma que los productos están preparados.', 422);
    checkReservation(d, assignment);
    assignment.preparedAt = now();
    assignment.preparedBy = user.id;
    assignment.preparationVersion = (assignment.preparationVersion ?? 0) + 1;
    audit(d, user, 'APORTE_PREPARADO', assignment.id, {
      lines: assignment.lines.map(({ allocations, ...line }) => line),
      version: assignment.preparationVersion,
    });
    return {
      id: assignment.id,
      message: 'Ayuda preparada. Disponible para que una brigada asuma la entrega.',
    };
  }
  requireRole(user, 'BRI');
  if (!eligibleBrigade(d, user.entityId))
    fail('La brigada no está habilitada para asumir entregas.', 403);
  const assignment = d.assignments.find((a) => a.id === body.id);
  if (!assignment || !availablePickup(d, assignment))
    fail('La entrega ya no está disponible.', 409);
  if ((assignment.preparationVersion ?? 0) !== body.version)
    fail('La preparación cambió. Revisa la carga de nuevo.', 409);
  if (body.capacityConfirmed !== true)
    fail('Confirma que tu brigada puede trasladar esta carga.', 422);
  const request = checkReservation(d, assignment);
  let dispatch = d.dispatches.find((x) => x.assignmentId === assignment.id);
  if (dispatch) {
    // A legacy assignment does not prove that the brigade accepted it.
    audit(d, user, 'ASIGNACION_ANTERIOR_ACEPTADA', dispatch.id, {
      previousBrigadeId: dispatch.brigadeId,
      brigadeId: user.entityId,
    });
    dispatch.brigadeId = user.entityId;
    dispatch.routeVerification = null;
  } else {
    dispatch = {
      id: id(),
      code: code('DESP', d.dispatches),
      assignmentId: assignment.id,
      requestId: request.id,
      communeId: request.communeId,
      destination: request.destination ? structuredClone(request.destination) : null,
      ngoId: assignment.ngoId,
      warehouseId: assignment.warehouseId,
      brigadeId: user.entityId,
      state: 'AUTORIZADO',
      createdAt: now(),
      lines: assignment.lines.map(({ allocations, ...line }) => ({
        productId: line.productId,
        quantity: line.quantity - (line.released ?? 0),
      })),
    };
    d.dispatches.push(dispatch);
    assignment.dispatchId = dispatch.id;
  }
  dispatch.acceptedAt = now();
  dispatch.acceptedBy = user.id;
  dispatch.capacityConfirmed = true;
  assignment.state = 'SALIDA_AUTORIZADA';
  audit(d, user, 'ENTREGA_ASUMIDA', dispatch.id, {
    assignmentId: assignment.id,
    brigadeId: user.entityId,
    lines: dispatch.lines,
  });
  return {
    id: dispatch.id,
    message: !assignment.preparedAt
      ? 'Tu brigada asumió la entrega. La ONG debe confirmar la preparación antes del retiro.'
      : dispatch.state === 'INTERRUMPIDO'
        ? 'Tu brigada asumió la entrega. Resuelve la interrupción antes del retiro.'
        : 'Tu brigada asumió la entrega. Comprueba el acceso y registra el retiro.',
  };
}
