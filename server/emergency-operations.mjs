import { assignmentReservesStock } from '../shared/assignment-state.mjs';
import { audit, balance, fail, hasPendingDispatchResolution, id, isoDate, now, requireRole } from './domain-core.mjs';
import { administerEmergency } from './emergencies.mjs';
import { canManageSimulation, emergencyIncludesCommunity, hazardTypes, resolveEmergencyScope } from './emergency-access.mjs';
import { localizedExercise } from './localized-exercise.mjs';

export const emergencyCommands = new Set(['SET_COORDINATION_ACCESS', 'CREATE_EMERGENCY', 'UPDATE_EMERGENCY', 'REASSIGN_EMERGENCY', 'CLOSE_EMERGENCY_ASSIGNMENTS', 'FINALIZE_EMERGENCY']);
const only = (body, fields) => {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !fields.includes(k))) fail('El formulario contiene campos no permitidos.', 422);
};
const text = (value, field, label, limit = 1000) => {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) fail('Revisa los campos de la emergencia.', 422, { [field]: label });
  return value.trim();
};
const entry = (actor, action, reason) => ({ id: id(), at: now(), actor: { id: actor.id, name: actor.name, role: actor.role }, action, reason });
const versioned = (rows, body) => {
  const item = rows.find(e => e.id === body.id);
  if (!item) fail('No se encontró una emergencia accesible.', 404);
  if (!Number.isSafeInteger(body.version) || body.version !== (item.version ?? 1)) fail('La emergencia cambió. Actualiza y vuelve a revisar.', 409);
  return item;
};

function profile(d, body, registrationVersion = 3) {
  const name = text(body.name, 'name', 'Indica el nombre de la emergencia.', 180);
  if (!Object.hasOwn(hazardTypes, body.hazardType)) fail('Selecciona el tipo de peligro.', 422, { hazardType: 'Elige una opción del catálogo.' });
  const description = text(body.description, 'description', 'Describe la situación reportada.', 4000);
  const scope = resolveEmergencyScope(body.scope);
  if (!['REPORTADA', 'CONTRASTADA', 'ESTIMADA'].includes(body.informationStatus)) fail('Indica el estado de la información.', 422);
  only(body.location, ['reference', 'position']);
  const reference = text(body.location.reference, 'location.reference', 'Indica la ubicación conocida o referencia.', 500);
  const position = body.location.position ?? null;
  if (position !== null && (!Array.isArray(position) || position.length !== 2 || !position.every(Number.isFinite) || Math.abs(position[0]) > 90 || Math.abs(position[1]) > 180)) fail('Coordenadas inválidas.', 422, { 'location.position': 'Indica latitud y longitud válidas o deja la ubicación sin coordenadas.' });
  if (position && scope.bounds && (position[1] < scope.bounds[0] || position[1] > scope.bounds[2] || position[0] < scope.bounds[1] || position[0] > scope.bounds[3])) fail('El punto está fuera del ámbito seleccionado.', 422, { 'location.position': 'Revisa el punto o el territorio seleccionado.' });
  only(body.source, ['reference', 'observedAt']);
  const source = { reference: text(body.source.reference, 'source.reference', 'Identifica quién comunicó la información o su documento.', 1000), observedAt: body.source.observedAt ?? null };
  if (source.observedAt !== null) {
    const parts = typeof source.observedAt === 'string' && source.observedAt.match(/^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/);
    if (!parts || !isoDate(parts[1]) || +parts[2] > 23 || +parts[3] > 59 || +(parts[4] ?? 0) > 59 || !Number.isFinite(Date.parse(source.observedAt)) || Date.parse(source.observedAt) > Date.now() + 300000) fail('Revisa el momento de observación.', 422, { 'source.observedAt': 'Usa una fecha válida que no esté en el futuro, o deja el momento sin precisar.' });
  }
  if (!Array.isArray(body.communityIds) || body.communityIds.length > 2000 || new Set(body.communityIds).size !== body.communityIds.length || body.communityIds.some(id => !d.communes.some(c => c.id === id))) fail('Revisa las comunidades seleccionadas.', 422, { communityIds: 'Selecciona comunidades registradas sin repetirlas.' });
  if (registrationVersion < 3 && body.districts !== undefined) fail('Este registro conserva su selección anterior. Crea un ejercicio nuevo para usar distritos y participantes explícitos.', 409);
  const selection = registrationVersion < 3 ? { registrationVersion, scope } : localizedExercise(d, body, scope, position);
  const value = { ...selection, simulation: true, name, hazardType: body.hazardType, description, informationStatus: body.informationStatus, location: { reference, position }, source, communityIds: [...body.communityIds] };
  if (body.communityIds.some(id => !emergencyIncludesCommunity(value, d.communes.find(c => c.id === id)))) fail('Una comunidad queda fuera del ámbito indicado.', 422, { communityIds: 'Revisa la ubicación territorial de las comunidades.' });
  return value;
}

function requireCoordinator(d, user, emergency) {
  if (!canManageSimulation(d, user, emergency)) fail('Solo el superadmin puede gestionar un simulacro en la instancia de ensayo.', 403);
  if (emergency.state === 'FINALIZADA') fail('La emergencia ya tiene un informe final. Sus datos se conservan.', 409);
}

export function executeEmergencyOperation(d, user, type, body) {
  if (!emergencyCommands.has(type)) fail('Operación desconocida.', 404);
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('El formulario contiene datos no válidos.', 422);
  if (!d.emergencyAccessVersion) fail('La coordinación requiere una instalación de cuentas personales actualizada.', 409);
  if (['SET_COORDINATION_ACCESS', 'REASSIGN_EMERGENCY'].includes(type)) fail('La coordinación administrativa ya no forma parte de este sistema.', 403);
  requireRole(user, 'ADMIN');
  if (d.trainingWorkspace !== true) fail('Inicia el simulacro en la instancia de ensayo. Los datos habituales se conservan.', 403);
  if (type === 'CREATE_EMERGENCY') {
    only(body, ['name', 'hazardType', 'description', 'scope', 'districts', 'location', 'source', 'informationStatus', 'communityIds']);
    const value = profile(d, body), at = now();
    const emergency = { ...value, id: id(), state: 'ACTIVA', startAt: at, registeredAt: at, registeredBy: { id: user.id, name: user.name }, version: 1, history: [entry(user, 'SIMULACRO_INICIADO', 'Ejercicio iniciado sin crear participantes ni existencias.')] };
    d.emergencies.push(emergency);
    audit(d, user, 'EMERGENCIA_REGISTRADA', emergency.id, { scope: emergency.scope, hazardType: emergency.hazardType, informationStatus: emergency.informationStatus });
    return { id: emergency.id, message: 'Simulacro iniciado.' };
  }
  const emergency = versioned(d.emergencies, body);
  requireCoordinator(d, user, emergency);
  if (type === 'UPDATE_EMERGENCY') {
    only(body, ['id', 'version', 'name', 'hazardType', 'description', 'scope', 'districts', 'location', 'source', 'informationStatus', 'communityIds', 'reason']);
    const value = profile(d, body, emergency.registrationVersion ?? 2), reason = text(body.reason, 'reason', 'Explica la corrección.', 2000);
    const related = d.requests.filter(r => r.emergencyId === emergency.id);
    if (related.some(r => !emergencyIncludesCommunity(value, { ...d.communes.find(c => c.id === r.communeId), ...(r.destination?.administrativeArea ? { administrativeArea: r.destination.administrativeArea } : {}) }))) fail('El nuevo ámbito excluiría solicitudes ya vinculadas. No se modificó la emergencia.', 409);
    const previous = Object.fromEntries(Object.keys(value).map(key => [key, structuredClone(emergency[key] ?? null)]));
    Object.assign(emergency, value, { version: (emergency.version ?? 1) + 1, updatedAt: now(), history: [...(emergency.history ?? []), { ...entry(user, 'DATOS_EMERGENCIA_CORREGIDOS', reason), previous }] });
    audit(d, user, 'DATOS_EMERGENCIA_CORREGIDOS', emergency.id, { version: emergency.version, reason });
    return { id: emergency.id, message: 'Datos de la emergencia actualizados. La versión anterior se conserva.' };
  }
  only(body, ['id', 'version', 'reason']);
  const reason = text(body.reason, 'reason', 'Indica el motivo del cierre.', 500);
  const action = type === 'CLOSE_EMERGENCY_ASSIGNMENTS' ? 'close-assignments' : 'finalize';
  const result = administerEmergency(d, { action, emergencyId: emergency.id, eventId: id(), operator: user.name, actor: user, reason });
  emergency.version = (emergency.version ?? 1) + 1;
  emergency.history = [...(emergency.history ?? []), entry(user, action === 'finalize' ? 'EMERGENCIA_FINALIZADA' : 'NUEVAS_ASIGNACIONES_CERRADAS', reason)];
  if (action === 'finalize') d.reports.find(r => r.emergency.id === emergency.id).emergency = structuredClone(emergency);
  return { ...result, id: emergency.id, message: action === 'finalize' ? 'Simulacro finalizado. Informe disponible.' : 'Simulacro en cierre. Las operaciones pendientes pueden completarse.' };
}

export function emergencySummary(d, emergencyId) {
  const requests = d.requests.filter(r => r.emergencyId === emergencyId), ids = new Set(requests.map(r => r.id));
  const dispatches = d.dispatches.filter(x => ids.has(x.requestId));
  return { requests: requests.length,
    reportId: d.reports.find(r => r.emergency.id === emergencyId)?.id ?? null,
    reservations: d.assignments.filter(a => ids.has(a.requestId) && assignmentReservesStock(a)).length,
    pendingDispatches: dispatches.filter(x => hasPendingDispatchResolution(d, x)).length,
    unsatisfiedRequests: requests.filter(r => balance(d, r).some(l => l.unsatisfied > 0)).length };
}

// The context belongs to the current screen, never to a globally selected event.
export function checkEmergencyContext(d, type, payload, expected) {
  if (!d.emergencyAccessVersion || expected === undefined) return;
  let actual;
  if (type === 'CREATE_REQUEST') actual = payload.emergencyId;
  else if (emergencyCommands.has(type) && type !== 'SET_COORDINATION_ACCESS' && type !== 'CREATE_EMERGENCY') actual = payload.id;
  else {
    const row = ['requests', 'proposals', 'assignments', 'dispatches', 'receipts'].flatMap(key => d[key]).find(r => r.id === payload.id);
    if (row) actual = row.emergencyId !== undefined ? row.emergencyId : d.requests.find(r => r.id === row.requestId)?.emergencyId;
  }
  if (actual !== undefined && expected !== (actual ?? 'none')) fail('La operación pertenece a otra emergencia. Revisa el contexto antes de enviarla.', 409);
}
