// One current recovery task per request/NGO; older proposal versions stay in history.
export function recoverableProposals(data) {
  const latest = new Map();
  for (const p of data.proposals) latest.set(`${p.requestId}:${p.ngoId}`, p);
  return [...latest.values()].filter(p => {
    if (p.state !== 'EXPIRADA' || p.reconsideredAt || !data.warehouses.some(w => w.id === p.warehouseId && w.active !== false)) return false;
    const request = data.requests.find(r => r.id === p.requestId);
    if (!request || request.state === 'ATENDIDA' || request.emergencyId && !data.emergencies.some(e => e.id === request.emergencyId && e.state === 'ACTIVA')) return false;
    return request.balance?.some(b => b.unassigned > 0 && data.warehouseStock.some(s => s.warehouseId === p.warehouseId && s.productId === b.productId && s.available > 0));
  });
}
