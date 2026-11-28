import { assignmentReservesStock } from '../shared/assignment-state.mjs';
import { audit, fail, hasPendingDispatchResolution, now } from './domain-core.mjs';
import { finalizeEmergency } from './model.mjs';

// Historical lifecycle; HTTP restricts it to admin-owned exercises in a training workspace.
export function administerEmergency(d, { action, emergencyId, name, eventId, operator, reason, actor: accountActor }) {
  if (![operator, reason, eventId, emergencyId].every(v => typeof v === 'string' && v.trim() && v.length <= 500)) fail('Identifica operador, motivo, emergencia y evento administrativo.');
  const signature = JSON.stringify({ action, emergencyId, name: name ?? null, operator, reason });
  const previous = d.administrativeEvents?.[eventId];
  if (previous) {
    if (previous.signature !== signature) fail('El evento administrativo pertenece a otra operación.', 409);
    return previous.result;
  }
  if (d.processedEvents.includes(eventId)) fail('Este identificador ya pertenece a un evento histórico.', 409);
  const actor = accountActor ?? { id: `operador:${operator}`, name: operator, role: 'SYS', entityId: null };
  let emergency = d.emergencies.find(e => e.id === emergencyId);
  if (action === 'activate') {
    if (emergency) fail('El identificador de emergencia ya fue utilizado.', 409);
    if (typeof name !== 'string' || !name.trim() || name.length > 200) fail('Indica el nombre de la emergencia.');
    emergency = { id: emergencyId, name: name.trim(), state: 'ACTIVA', startAt: now(), description: reason };
    d.emergencies.push(emergency); d.activeEmergencyId = emergency.id;
  } else {
    if (!emergency) fail('Emergencia inexistente.', 404);
    if (action === 'close-assignments') {
      if (emergency.state !== 'ACTIVA') fail('La emergencia no admite este cierre.', 409);
      emergency.state = 'CONCILIACION'; emergency.assignmentsClosedAt = now();
      const ids = new Set(d.requests.filter(r => r.emergencyId === emergencyId).map(r => r.id));
      for (const p of d.proposals.filter(p => ids.has(p.requestId) && p.state === 'PENDIENTE')) { p.state = 'INVALIDADA'; p.reason = 'Cierre de nuevas asignaciones.'; }
    } else if (action === 'finalize') {
      if (emergency.state !== 'CONCILIACION') fail('Cierra nuevas asignaciones antes del informe final.', 409);
      const requests = new Set(d.requests.filter(r => r.emergencyId === emergencyId).map(r => r.id));
      const reservations = d.assignments.filter(a => requests.has(a.requestId) && assignmentReservesStock(a));
      const pending = d.dispatches.filter(x => requests.has(x.requestId) && hasPendingDispatchResolution(d, x));
      if (reservations.length || pending.length) fail(`Conciliación pendiente: ${reservations.length} reservas y ${pending.length} despachos. Resuelve la custodia antes de publicar.`, 409);
      audit(d, actor, 'CIERRE_FINAL_AUTORIZADO', emergencyId, { eventId, reason });
      finalizeEmergency(d, { id: eventId, type: 'EMERGENCIA_FINALIZADA', emergencyId, operator, reason, actor });
    } else fail('Acción administrativa desconocida.');
  }
  audit(d, actor, `EMERGENCIA_${action.toUpperCase().replaceAll('-', '_')}`, emergencyId, { eventId, reason });
  const result = { emergencyId, state: emergency.state, message: `Emergencia en estado ${emergency.state}.` };
  (d.administrativeEvents ??= {})[eventId] = { signature, result };
  return result;
}
