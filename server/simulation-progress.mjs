import { assignmentReservesStock } from '../shared/assignment-state.mjs';
import { balance, custodyLines, hasPendingDispatchResolution, requestState } from './domain-core.mjs';
import { emergencyIncludesCommunity } from './emergency-access.mjs';

export function simulationProgress(scope, user, emergency) {
  if (user.role !== 'ADMIN' || !scope.trainingWorkspace || !emergency?.simulation) return null;
  const requests = scope.requests.filter(r => r.emergencyId === emergency.id);
  const communities = scope.communes.filter(c => emergencyIncludesCommunity(emergency, c) || requests.some(r => r.communeId === c.id));
  const operations = requests.map(r => {
    const assignments = scope.assignments.filter(a => a.requestId === r.id);
    const dispatches = scope.dispatches.filter(x => x.requestId === r.id);
    const receipts = scope.receipts.filter(receipt => receipt.requestId === r.id);
    const quantities = balance(scope, r);
    return {
      id: r.id, code: r.code, communeId: r.communeId, state: requestState(scope, r),
      unassigned: quantities.some(q => q.unassigned > 0),
      preparing: assignments.filter(a => a.state === 'RESERVADA').length,
      pickup: dispatches.filter(x => x.state === 'AUTORIZADO').length,
      transit: dispatches.filter(x => x.state === 'EN_TRANSITO').length,
      receiptPending: dispatches.filter(x => x.arrivedAt && !receipts.some(receipt => receipt.dispatchId === x.id && receipt.final !== false)).length,
      incidents: dispatches.filter(x => x.state === 'INTERRUMPIDO' || x.pendingReturn || x.pendingHandoff ||
        receipts.some(receipt => receipt.dispatchId === x.id && receipt.state === 'CON_OBSERVACIONES' && custodyLines(scope, x).some(l => l.quantity > 0))).length,
      pendingOperations: assignments.filter(assignmentReservesStock).length +
        dispatches.filter(x => hasPendingDispatchResolution(scope, x, receipts)).length,
    };
  });
  return {
    communities: communities.map(c => {
      const rows = operations.filter(r => r.communeId === c.id);
      const sum = key => rows.reduce((n, r) => n + r[key], 0);
      return { id: c.id, name: c.name, position: c.position, summary: {
        requests: rows.length, fulfilled: rows.filter(r => r.state === 'ATENDIDA').length,
        unassigned: rows.filter(r => r.unassigned).length, preparing: sum('preparing'), pickup: sum('pickup'),
        transit: sum('transit'), receiptPending: sum('receiptPending'), incidents: sum('incidents'), pendingOperations: sum('pendingOperations'),
      } };
    }),
    operations,
  };
}
