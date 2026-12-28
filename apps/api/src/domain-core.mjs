import { communityScenarios, assessRisk, assessPriority } from './assessments.mjs';
import { requestInEmergencyContext } from './emergency-context.mjs';

class DomainError extends Error {
  constructor(message, status = 422, fields = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const fail = (message, status = 422, fields) => {
  throw new DomainError(message, status, fields);
};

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
  const physical = sum(rows, (l) => l.physical);
  const reserved = sum(rows, (l) => l.reserved);
  return {
    physical,
    reserved,
    available: physical - reserved,
    cap: d.caps[`${ngoId}:${productId}`] ?? null,
  };
}

function movementTotal(dispatch, key, productId) {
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
