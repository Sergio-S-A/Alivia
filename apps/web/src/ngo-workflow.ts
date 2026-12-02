import type { Assignment, Data, Dispatch, Line, Proposal, Receipt } from './types';
import { donationInputErrors } from './donation-stock';

const MAX_LINE_CONTRIBUTION = 5_000;
function maxAllowedContribution(requested: number, pending: number) {
  if (pending <= 0) return 0;
  const margin = Math.max(5, Math.ceil(requested * 0.25));
  return Math.min(MAX_LINE_CONTRIBUTION, pending + margin);
}

export function receiptStatus(receipt?: Receipt, fallback = '') {
  return receipt?.final === false ? 'RECEPCION_PARCIAL' : (receipt?.state ?? fallback);
}
export function receiptTitle(receipt: Receipt) {
  return receipt.final === false
    ? 'Recepción en curso'
    : receipt.state === 'CON_OBSERVACIONES'
      ? 'Recepción finalizada con diferencias'
      : 'Recepción finalizada';
}
export function contributionSignature(data: Data, proposal: Proposal) {
  const request = data.requests.find((r) => r.id === proposal.requestId);
  return JSON.stringify([
    data.user.entityId,
    proposal.id,
    proposal.state,
    proposal.expiresAt,
    proposal.warehouseId,
    proposal.lines,
    request?.version,
    proposal.lines.map((line) => [
      line.productId,
      data.warehouseStock.find(
        (s) => s.warehouseId === proposal.warehouseId && s.productId === line.productId,
      )?.available ?? 0,
      request?.balance.find((b) => b.productId === line.productId)?.unassigned ?? 0,
    ]),
  ]);
}
export function contributionErrors(data: Data, proposal: Proposal, lines: Line[]) {
  const stock = data.warehouseStock.filter((s) => s.warehouseId === proposal.warehouseId);
  const errors = donationInputErrors(stock, lines, proposal.lines);
  if (
    lines.length !== proposal.lines.length ||
    new Set(lines.map((l) => l.productId)).size !== lines.length ||
    lines.some((line) => !proposal.lines.some((p) => p.productId === line.productId))
  )
    errors.lines = 'La propuesta cambió. Conserva tus cantidades y revisa los productos actuales.';
  const request = data.requests.find((r) => r.id === proposal.requestId);
  lines.forEach((line, index) => {
    const pending = request?.balance.find((b) => b.productId === line.productId)?.unassigned ?? 0;
    if (line.quantity > pending)
      errors[`lines.${index}.quantity`] =
        `Quedan ${pending} unidades sin comprometer de esta necesidad.`;
  });
  return errors;
}
export function preparationSignature(assignment: Assignment) {
  return JSON.stringify([
    assignment.id,
    assignment.warehouseId,
    assignment.state,
    assignment.lines,
    assignment.preparationVersion,
    assignment.preparedAt,
    assignment.issues ?? [],
  ]);
}
export function adjustmentMinimum(options: Data['workspace']['lotOptions'], id: string) {
  const lot = options.find((item) => item.id === id);
  return lot ? Math.max(-1_000_000_000, -lot.physical + lot.reserved) : 0;
}

export function ngoMapContext(data: Data, warehouseId?: string, dispatch?: Dispatch) {
  const warehouse = data.warehouses.find((w) => w.id === (dispatch?.warehouseId ?? warehouseId));
  const currentPickup =
    !dispatch || (!dispatch.withdrawnAt && ['AUTORIZADO', 'INTERRUMPIDO'].includes(dispatch.state));
  return {
    warehouse,
    origin: currentPickup ? warehouse?.position : undefined,
    route: currentPickup ? dispatch?.route : dispatch?.routeAtWithdrawal,
  };
}

export function supportBounds(
  data: Data,
  requestId: string,
  productId: string,
  warehouseId: string,
) {
  const balance = data.requests
    .find((r) => r.id === requestId)
    ?.balance.find((l) => l.productId === productId);
  const requested = balance?.requested ?? 0;
  const pending = balance?.unassigned ?? 0;
  const inventory = data.warehouseStock.find(
    (s) => s.warehouseId === warehouseId && s.productId === productId,
  );
  const committed = data.assignments
    .filter((a) => a.requestId === requestId)
    .reduce(
      (n, a) => n + (a.lines.find((l) => l.productId === productId)?.effectiveQuantity ?? 0),
      0,
    );
  const capRemaining = inventory?.cap == null ? Infinity : Math.max(0, inventory.cap - committed);
  const maxAllowed = Math.max(
    0,
    Math.min(maxAllowedContribution(requested, pending), capRemaining),
  );
  return {
    requested,
    pending,
    available: inventory?.available ?? 0,
    maxAllowed,
    recommended: Math.min(pending, maxAllowed),
  };
}

export function supportMaximum(
  data: Data,
  requestId: string,
  productId: string,
  warehouseId: string,
) {
  return supportBounds(data, requestId, productId, warehouseId).maxAllowed;
}
