// The 2017 presentation projects dates without changing SQLite or geographic evidence.
const floodStart = Date.parse('2017-03-27T08:00:00-05:00');
const dateFields = ['createdAt', 'decidedAt', 'withdrawnAt', 'arrivedAt', 'confirmedAt', 'publishedAt', 'startAt', 'closedAt', 'at', 'expiry'];
const seedSituations = new Map([
  ['80 familias requieren alimentos y refugio temporal. Solicitud de demostración para recorrer el flujo completo.', '80 familias requieren alimentos y refugio temporal.'],
  ['Escenario de inventario insuficiente: se solicitan más carpas que las disponibles.', 'Familias afectadas requieren carpas para refugio temporal.'],
  ['Escenario histórico: asistencia a familias tras el simulacro.', 'Familias afectadas por las lluvias requieren asistencia.']
]);

function offset(data) {
  const emergency = data.emergencies.find(item => item.id === data.activeEmergencyId);
  const original = Date.parse(emergency?.startAt);
  return Number.isFinite(original) ? floodStart - original : 0;
}
function shiftDate(value, delta) {
  if (!value) return value;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  const result = new Date(parsed + delta).toISOString();
  return value.length === 10 ? result.slice(0, 10) : result;
}
export function presentationDate(data, value, enabled = true) {
  return enabled && data.presentationYear !== 2017 ? shiftDate(value, offset(data)) : value;
}
function record(item, delta) {
  const result = { ...item };
  for (const key of dateFields) if (result[key]) result[key] = shiftDate(result[key], delta);
  if (seedSituations.has(result.situation)) result.situation = seedSituations.get(result.situation);
  if (result.observation === 'Recepción con diferencia registrada en el escenario.') result.observation = 'Recepción con diferencias registradas.';
  if (result.batch?.startsWith('DEMO-')) result.batch = result.batch.replace('DEMO-', 'ALM-');
  return result;
}
function emergency(item, delta) {
  const result = record(item, delta);
  if (item.id === 'lluvias-2026') return { ...result, name: 'Desborde del río Piura · 2017', description: 'Atención humanitaria a comunidades afectadas por inundaciones.' };
  if (item.id === 'simulacro-previo') return { ...result, name: 'Lluvias previas · Piura 2017', description: 'Atención a familias afectadas por las lluvias.' };
  return result;
}
export function presentRoute(item) {
  if (!item?.scenario) return item;
  return { ...item, scenario: { ...item.scenario, closures: item.scenario.closures.map(closure => ({
    ...closure, name: closure.name.replace('inundación simulada', 'inundación').replace('cierre simulado', 'cierre'),
    reason: closure.reason.replace('del escenario', '').replace('en el escenario', '').replace('precargada ', '').trim(),
    note: closure.source ? closure.note : 'Estado vial pendiente de verificación en campo.'
  })) } };
}
export function presentOperations(data, enabled = true) {
  if (enabled && data.simulatedOperations !== false) data = { ...data, products: data.products.map(product => product.id === 'agua' ? { ...product, name: 'Agua potable' } : product) };
  if (!enabled || data.presentationYear === 2017) return data;
  const delta = offset(data), result = { ...data, presentationYear: 2017, presentationNow: shiftDate(new Date().toISOString(), delta) };
  for (const key of ['requests', 'proposals', 'assignments', 'dispatches', 'receipts', 'lots', 'movements', 'audit'])
    if (data[key]) result[key] = data[key].map(item => record(item, delta));
  if (data.workspace?.lotOptions) result.workspace = { ...data.workspace, lotOptions: data.workspace.lotOptions.map(item => record(item, delta)) };
  if (result.dispatches) result.dispatches = result.dispatches.map(item => ({ ...item, route: presentRoute(item.route) }));
  if (data.geographicScenarios) result.geographicScenarios = data.geographicScenarios.map(item => ({ ...item, route: presentRoute(item.route) }));
  result.emergencies = data.emergencies.map(item => emergency(item, delta));
  if (data.reports) result.reports = data.reports.map(item => {
    const report = record(item, delta);
    report.emergency = emergency(item.emergency, delta);
    for (const key of ['requests', 'proposals', 'assignments', 'dispatches', 'receipts', 'audit'])
      report[key] = item[key].map(row => record(row, delta));
    report.dispatches = report.dispatches.map(item => ({ ...item, route: presentRoute(item.route) }));
    return report;
  });
  return result;
}
export function storagePayload(data, type, payload, enabled = true) {
  if (!enabled || type !== 'ADD_STOCK' || !payload?.expiry) return payload;
  return { ...payload, expiry: shiftDate(payload.expiry, -offset(data)) };
}
