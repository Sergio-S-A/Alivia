import { audit, stock, now, id, code, withRequestAssessment, effectiveCommitment } from './domain-core.mjs';
import { compareAttention } from './assessments.mjs';

export function rejectedProposalPairs(d, at = Date.now()) {
  return new Set(d.proposals.filter(p => p.state === 'RECHAZADA' && !p.reconsideredAt &&
    (p.rejectionKind !== 'TEMPORAL' || Date.parse(p.retryAt) > at)).map(p => `${p.requestId}:${p.ngoId}`));
}

export function matching(d, at = Date.now()) {
  const expiryMinutes = d.matchingPolicy?.validityMinutes ?? 30;
  const rejected = rejectedProposalPairs(d, at), wanted = new Map(), tentative = {};
  const activeEmergencies = new Set(d.emergencies.filter(e => e.state === 'ACTIVA').map(e => e.id));
  const ranked = d.requests.filter(r => r.emergencyId == null || activeEmergencies.has(r.emergencyId))
    .map(r => withRequestAssessment(d, r)).sort(compareAttention);
  const warehousesByNgo = Map.groupBy(d.warehouses.filter(w => w.active !== false), w => w.ngoId);
  const assignmentsByRequest = Map.groupBy(d.assignments, a => a.requestId);
  const stockByWarehouseAndProduct = new Map();
  for (const proposal of d.proposals.filter(p => p.state === 'PENDIENTE')) {
    if (proposal.expiresAt && Date.parse(proposal.expiresAt) <= at) {
      proposal.state = 'EXPIRADA';
      proposal.reason = 'Venció el plazo de decisión. Otras organizaciones pueden atender; puedes reconsiderar.';
      d.responses[`${proposal.requestId}:${proposal.ngoId}`] = { retryAt: new Date(at + expiryMinutes * 60000).toISOString() };
      audit(d, null, 'PROPUESTA_EXPIRADA', proposal.id, proposal.reason);
    }
  }
  // Alternatives coexist; only approval commits shared demand inside the transaction.
  for (const request of ranked) for (const ngo of d.ngos) {
    const pair = `${request.id}:${ngo.id}`, response = d.responses[pair];
    if (rejected.has(pair) || (response?.retryAt && Date.parse(response.retryAt) > at)) continue;
    const demand = request.balance.map(({ productId, unassigned }) => ({ productId, unassigned, quantity: unassigned }));
    const assignments = (assignmentsByRequest.get(request.id) ?? []).filter(a => a.ngoId === ngo.id);
    for (const warehouse of warehousesByNgo.get(ngo.id) ?? []) {
      const lines = [];
      for (const need of demand) {
        if (need.quantity === 0) continue;
        const key = `${warehouse.id}:${need.productId}`;
        // Matching only proposes quantities. Physical stock is unchanged during this calculation.
        if (!stockByWarehouseAndProduct.has(key)) stockByWarehouseAndProduct.set(key, stock(d, ngo.id, need.productId, warehouse.id));
        const available = stockByWarehouseAndProduct.get(key);
        const approved = assignments.reduce((n, a) => n + effectiveCommitment(d, a, need.productId), 0);
        const offeredElsewhere = need.unassigned - need.quantity;
        const cap = available.cap === null ? Infinity : Math.max(0, available.cap - approved - offeredElsewhere);
        const quantity = Math.min(need.quantity, Math.max(0, available.available - (tentative[key] ?? 0)), cap);
        if (quantity > 0) {
          lines.push({ productId: need.productId, quantity });
          need.quantity -= quantity; tentative[key] = (tentative[key] ?? 0) + quantity;
        }
      }
      if (lines.length) wanted.set(`${request.id}:${warehouse.id}`, { request, ngo, warehouse, lines });
    }
  }
  for (const proposal of d.proposals.filter(p => p.state === 'PENDIENTE')) {
    const key = `${proposal.requestId}:${proposal.warehouseId}`, next = wanted.get(key);
    if (next && proposal.requestVersion === next.request.version && JSON.stringify(proposal.lines) === JSON.stringify(next.lines)) {
      proposal.expiresAt ??= new Date(at + expiryMinutes * 60000).toISOString();
      wanted.delete(key);
    } else {
      proposal.state = 'INVALIDADA'; proposal.reason = 'Cambió la demanda, el origen o la disponibilidad aplicable.';
      audit(d, null, 'PROPUESTA_INVALIDADA', proposal.id, proposal.reason);
    }
  }
  for (const { request, ngo, warehouse, lines } of wanted.values()) {
    const proposal = { id: id(), code: code('PROP', d.proposals), requestId: request.id, ngoId: ngo.id,
      warehouseId: warehouse.id, lines, state: 'PENDIENTE', createdAt: now(), expiresAt: new Date(at + expiryMinutes * 60000).toISOString(),
      inventoryRevision: d.inventoryRevision, requestVersion: request.version,
      reason: 'Alternativa sin reserva; prioridad, almacén, disponibilidad, topes y lotes utilizables. La aprobación revalida el saldo.' };
    d.proposals.push(proposal); audit(d, null, 'MATCHING_PROPUESTO', proposal.id, { requestId: request.id, ngoId: ngo.id, lines });
  }
}
