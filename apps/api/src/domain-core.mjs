import { randomUUID } from 'node:crypto';
import { communityScenarios, assessRisk, assessPriority } from './assessments.mjs';
import { requestInEmergencyContext } from './emergency-context.mjs';

export class DomainError extends Error {
  constructor(message, status = 422, fields = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}
export const fail = (message, status = 422, fields) => {
  throw new DomainError(message, status, fields);
};
export const now = () => new Date().toISOString();
export const id = () => randomUUID();
export const code = (prefix, rows) => `${prefix}-${String(rows.length + 1).padStart(3, '0')}`;
export const sum = (rows, fn) => rows.reduce((total, row) => total + fn(row), 0);
export const publicUser = ({
  id,
  name,
  role,
  adminLevel,
  entityId,
  email,
  active,
  communityRole,
  permissions,
  membershipId,
  ngoRole,
  ngoPermissions,
  ngoMembershipId,
  brigadeRole,
  brigadePermissions,
  brigadeMembershipId,
  username,
  accessType,
  identityType,
  primaryRole,
  accountState,
  accountVersion,
}) => ({
  id,
  name,
  role,
  ...(adminLevel ? { adminLevel } : {}),
  entityId,
  email,
  active,
  ...(username
    ? {
        username,
        accessType,
        identityType,
        primaryRole: primaryRole ?? identityType,
        accountState,
        accountVersion,
      }
    : {}),
  ...(communityRole ? { communityRole, permissions, membershipId } : {}),
  ...(ngoRole ? { ngoRole, ngoPermissions, ngoMembershipId } : {}),
  ...(brigadeRole ? { brigadeRole, brigadePermissions, brigadeMembershipId } : {}),
});

export function audit(d, user, type, objectId, detail) {
  d.audit.push({
    id: id(),
    at: now(),
    userId: user?.id ?? 'sistema',
    actor: user?.name ?? 'Sistema',
    role: user?.role ?? 'SYS',
    entityId: user?.entityId ?? null,
    type,
    objectId,
    detail,
  });
}
export function eligibleLot(lot) {
  const usableOn = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  return lot?.condition === 'APTO' && (!lot.expiry || lot.expiry >= usableOn);
}
export function stock(d, ngoId, productId, warehouseId) {
  const rows = d.lots.filter(
    (l) =>
      l.ngoId === ngoId &&
      l.productId === productId &&
      (!warehouseId || l.warehouseId === warehouseId) &&
      eligibleLot(l),
  );
  const physical = sum(rows, (l) => l.physical),
    reserved = sum(rows, (l) => l.reserved);
  return {
    physical,
    reserved,
    available: physical - reserved,
    cap: d.caps[`${ngoId}:${productId}`] ?? null,
  };
}
export function balance(d, request) {
  const assignments = d.assignments.filter((a) => a.requestId === request.id);
  const dispatches = d.dispatches.filter((x) => x.requestId === request.id);
  const receipts = d.receipts.filter((r) => r.requestId === request.id);
  return request.lines.map((line) => {
    const grossApproved = sum(
      assignments,
      (a) => a.lines.find((l) => l.productId === line.productId)?.quantity ?? 0,
    );
    const approved = sum(assignments, (a) => effectiveCommitment(d, a, line.productId));
    const withdrawn = sum(dispatches, (x) =>
      x.withdrawnAt ? (x.lines.find((l) => l.productId === line.productId)?.quantity ?? 0) : 0,
    );
    const received = sum(
      receipts,
      (r) => r.lines.find((l) => l.productId === line.productId)?.conforming ?? 0,
    );
    return {
      ...line,
      grossApproved,
      requested: line.quantity,
      approved,
      withdrawn,
      received,
      approvedNotReceived: Math.max(0, approved - received),
      unassigned: Math.max(0, line.quantity - approved),
      unsatisfied: Math.max(0, line.quantity - received),
    };
  });
}
function stateForBalance(rows) {
  if (rows.every((l) => l.unsatisfied === 0)) return 'ATENDIDA';
  if (rows.some((l) => l.received > 0)) return 'PARCIAL';
  if (rows.some((l) => l.approved > 0)) return 'EN_ATENCION';
  return 'PRESENTADA';
}
export function requestState(d, request) {
  return stateForBalance(balance(d, request));
}
export function withRequestAssessment(d, request) {
  const rows = balance(d, request);
  const priorityAssessment = assessPriority(
    d.simulatedOperations === false
      ? d.communityAssessments?.[request.communeId]
      : communityScenarios[request.communeId],
    [{ ...request, balance: rows }],
  );
  return {
    ...request,
    priorityAtCreation: request.priority,
    priority: priorityAssessment.level,
    prioritySimulated: d.simulatedOperations !== false,
    priorityAssessment,
    balance: rows,
    state: stateForBalance(rows),
  };
}
export function withCommunityAssessment(d, commune) {
  const inputs =
    d.simulatedOperations === false
      ? d.communityAssessments?.[commune.id]
      : communityScenarios[commune.id];
  const riskAssessment = assessRisk(inputs);
  const requests = d.requests
    .filter((r) => r.communeId === commune.id && requestInEmergencyContext(d, r))
    .map((r) => ({ ...r, balance: balance(d, r) }));
  const priorityAssessment = assessPriority(inputs, requests);
  return {
    ...commune,
    risk: riskAssessment.level,
    priority: priorityAssessment.level,
    riskAssessment,
    priorityAssessment,
  };
}
export function requireRole(user, role) {
  if (user.role !== role) fail('Esta operación no está permitida para tu rol.', 403);
}
export function owned(rows, resourceId, user, field) {
  const resource = rows.find((r) => r.id === resourceId);
  if (!resource || resource[field] !== user.entityId)
    fail('No se encontró un registro accesible para tu cuenta.', 404);
  return resource;
}
export function integer(value, min = 0) {
  return Number.isSafeInteger(value) && value >= min;
}
export function isoDate(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    Number.isNaN(Date.parse(value))
  )
    return false;
  return new Date(value).toISOString().slice(0, 10) === value;
}
export function validLines(d, lines, quantityKey = 'quantity') {
  const fields = {},
    seen = new Set();
  if (!Array.isArray(lines) || !lines.length || lines.length > d.products.length)
    fail('Selecciona al menos un producto válido.', 422, {
      lines: 'Añade productos del catálogo.',
    });
  lines.forEach((l, i) => {
    const product = d.products.find((p) => p.id === l.productId);
    if (!product) fields[`lines.${i}.productId`] = 'Selecciona un producto del catálogo.';
    if (seen.has(l.productId)) fields[`lines.${i}.productId`] = 'Este producto ya está incluido.';
    seen.add(l.productId);
    if (!integer(l[quantityKey], 1))
      fields[`lines.${i}.${quantityKey}`] = 'Indica una cantidad entera mayor que cero.';
    if (product && l.unit !== undefined && l.unit !== product.unit)
      fields[`lines.${i}.unit`] = 'La unidad no corresponde al producto.';
  });
  if (Object.keys(fields).length) fail('Revisa los campos señalados.', 422, fields);
}
export function reserveLots(d, ngoId, productId, quantity, warehouseId) {
  let pending = quantity;
  const allocations = [];
  const rows = d.lots
    .filter(
      (l) =>
        l.ngoId === ngoId &&
        l.productId === productId &&
        (!warehouseId || l.warehouseId === warehouseId) &&
        eligibleLot(l),
    )
    .sort(
      (a, b) =>
        (a.expiry ?? '9999').localeCompare(b.expiry ?? '9999') ||
        a.createdAt.localeCompare(b.createdAt),
    );
  for (const lot of rows) {
    const amount = Math.min(pending, lot.physical - lot.reserved);
    if (amount > 0) {
      lot.reserved += amount;
      allocations.push({ lotId: lot.id, quantity: amount });
      pending -= amount;
    }
  }
  if (pending) fail('El stock cambió. Revisa la propuesta vigente.', 409);
  return allocations;
}

export function movementTotal(dispatch, key, productId) {
  return (dispatch[key] ?? []).reduce(
    (total, event) => total + (event.lines.find((l) => l.productId === productId)?.quantity ?? 0),
    0,
  );
}
export function effectiveCommitment(d, assignment, productId) {
  const line = assignment.lines.find((l) => l.productId === productId);
  if (!line) return 0;
  if (Number.isInteger(line.effectiveQuantity)) return line.effectiveQuantity;
  const dispatch = d.dispatches.find((x) => x.assignmentId === assignment.id);
  if (!dispatch) return line.quantity - (line.released ?? 0);
  const receiptLine = d.receipts
    .find((r) => r.dispatchId === dispatch.id)
    ?.lines.find((l) => l.productId === productId);
  const returnedOrLost =
    movementTotal(dispatch, 'returns', productId) + movementTotal(dispatch, 'losses', productId);
  const replacement = receiptLine?.replacement ?? { damaged: 0, wrong: 0, missing: 0 };
  // Missing cargo returned after reception and its replacement refer to the same units.
  const overlap = Math.min(
    Math.max(0, returnedOrLost - (receiptLine?.excludedBeforeReceipt ?? 0)),
    replacement.missing,
  );
  return Math.max(
    0,
    line.quantity -
      (line.released ?? 0) -
      returnedOrLost -
      replacement.damaged -
      replacement.wrong -
      replacement.missing +
      overlap,
  );
}
export function custodyLines(d, dispatch) {
  const receipt = d.receipts.find((r) => r.dispatchId === dispatch.id);
  return dispatch.lines.map((line) => {
    const received = receipt?.lines.find((l) => l.productId === line.productId);
    const delivered = received ? received.conforming + received.damaged + received.wrong : 0;
    return {
      productId: line.productId,
      quantity:
        (dispatch.withdrawnAt ? line.quantity : 0) -
        delivered -
        movementTotal(dispatch, 'returns', line.productId) -
        movementTotal(dispatch, 'losses', line.productId),
    };
  });
}
export function hasPendingDispatchResolution(d, dispatch, receipts = d.receipts) {
  return Boolean(
    dispatch.pendingReturn ||
    dispatch.pendingHandoff ||
    custodyLines(d, dispatch).some((line) => line.quantity > 0) ||
    receipts.some((receipt) => receipt.dispatchId === dispatch.id && receipt.final === false),
  );
}
export function releaseReservation(d, assignment, user, reason) {
  if (d.dispatches.some((x) => x.assignmentId === assignment.id && x.withdrawnAt))
    fail('La ayuda ya está bajo custodia de Brigada.', 409);
  for (const line of assignment.lines) {
    for (const allocation of line.allocations) {
      const lot = d.lots.find((l) => l.id === allocation.lotId);
      const amount = allocation.quantity - (allocation.released ?? 0);
      lot.reserved -= amount;
      allocation.released = allocation.quantity;
    }
    line.released = line.quantity;
  }
  assignment.state = 'LIBERADA';
  assignment.resolvedAt = now();
  const dispatch = d.dispatches.find((x) => x.assignmentId === assignment.id);
  if (dispatch) {
    dispatch.state = 'CANCELADO';
    dispatch.cancelledAt = now();
  }
  audit(d, user, 'RESERVA_LIBERADA', assignment.id, { reason });
}
