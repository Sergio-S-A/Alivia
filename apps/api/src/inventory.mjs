import { assignmentReservesStock } from '@alivia/contracts/assignment-state.mjs';
import {
  audit,
  stock,
  eligibleLot,
  now,
  id,
  fail,
  requireRole,
  owned,
  reserveLots,
  releaseReservation,
} from './domain-core.mjs';

export const inventoryCommands = new Set(['SET_CAP', 'MARK_LOT', 'RESOLVE_RESERVATION']);
export function reservationIssues(d, assignment) {
  if (!assignmentReservesStock(assignment)) return [];
  return assignment.lines.flatMap((line) =>
    line.allocations
      .filter((a) => a.quantity > (a.released ?? 0))
      .flatMap((a) => {
        const lot = d.lots.find((l) => l.id === a.lotId);
        return !eligibleLot(lot) || lot.physical < lot.reserved
          ? [
              {
                lotId: a.lotId,
                productId: line.productId,
                quantity: a.quantity - (a.released ?? 0),
                condition: lot?.condition ?? 'SIN_DATOS',
                expiry: lot?.expiry ?? null,
              },
            ]
          : [];
      }),
  );
}
export function executeInventory(d, user, type, body) {
  requireRole(user, 'ONG');
  if (type === 'SET_CAP') {
    if (!d.products.some((p) => p.id === body.productId)) fail('Producto inexistente.');
    const key = `${user.entityId}:${body.productId}`,
      before = d.caps[key] ?? null;
    d.caps[key] = body.cap;
    audit(d, user, 'POLITICA_TOPE_MODIFICADA', body.productId, {
      before,
      after: body.cap,
      reason: body.reason,
    });
  } else if (type === 'MARK_LOT') {
    const lot = owned(d.lots, body.id, user, 'ngoId');
    const before = { condition: lot.condition, physical: lot.physical };
    if (body.condition === 'APTO' && !eligibleLot({ ...lot, condition: 'APTO' }))
      fail('El vencimiento impide declarar apto este lote.', 409);
    if (body.physical !== undefined && body.physical < lot.reserved) {
      for (const assignment of d.assignments.filter(
        (a) =>
          assignmentReservesStock(a) &&
          a.lines.some((l) => l.allocations.some((x) => x.lotId === lot.id)),
      ))
        releaseReservation(d, assignment, user, `Recuento físico: ${body.reason}`);
    }
    lot.condition = body.condition;
    if (body.physical !== undefined) lot.physical = body.physical;
    audit(d, user, 'CONDICION_LOTE_REVISADA', lot.id, {
      before,
      after: { condition: lot.condition, physical: lot.physical },
      reason: body.reason,
    });
  } else {
    const assignment = owned(d.assignments, body.id, user, 'ngoId');
    if (!assignmentReservesStock(assignment)) fail('La reserva ya no puede modificarse.', 409);
    if (body.mode === 'RELEASE') releaseReservation(d, assignment, user, body.reason);
    else {
      const previous = structuredClone(assignment.lines);
      for (const line of assignment.lines)
        for (const a of line.allocations)
          d.lots.find((l) => l.id === a.lotId).reserved -= a.quantity - (a.released ?? 0);
      for (const line of assignment.lines) {
        const quantity = line.quantity - (line.released ?? 0);
        if (stock(d, assignment.ngoId, line.productId, assignment.warehouseId).available < quantity)
          fail(
            'No hay lotes utilizables suficientes en este almacén. Puedes liberar la reserva.',
            409,
          );
        line.allocations = reserveLots(
          d,
          assignment.ngoId,
          line.productId,
          quantity,
          assignment.warehouseId,
        );
      }
      delete assignment.preparedAt;
      delete assignment.preparedBy;
      assignment.preparationVersion = (assignment.preparationVersion ?? 0) + 1;
      (assignment.resolutions ??= []).push({
        id: id(),
        at: now(),
        userId: user.id,
        reason: body.reason,
        previous,
      });
      audit(d, user, 'LOTES_RESERVADOS_SUSTITUIDOS', assignment.id, {
        reason: body.reason,
        lines: assignment.lines.map(({ allocations, ...l }) => l),
      });
    }
  }
  d.inventoryRevision++;
  return { message: 'Inventario y compromisos actualizados con trazabilidad.' };
}
