import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../../server/database.mjs';
import { cleanUsernameState } from '../../server/clean-start.mjs';
import { activateAdministrator, registerIdentity } from '../../server/communities.mjs';
import { execute } from '../../server/model.mjs';
import { administrativeMetadata } from '../../server/administrative-territory.mjs';
import { resolveEmergencyScope } from '../../server/emergency-access.mjs';

export const fixturePassword = 'Solo-pruebas-emergencias-2026!';
export const countryScope = { level: 'COUNTRY', countryCode: 'PE' };
export const departmentScope = code => ({ level: 'DEPARTMENT', countryCode: 'PE', departmentCode: code, catalogVersion: administrativeMetadata.version });
export function emergencyFixture({ trainingWorkspace = true, simulated = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'alivia-f1-'));
  const { state, token } = cleanUsernameState('admin_f1', { trainingWorkspace }); state.simulatedOperations = simulated;
  writeFileSync(join(directory, 'state.json'), JSON.stringify(state), { mode: 0o600 });
  const store = openStore(directory, { allowCreate: false });
  const admin = store.enroll(d => activateAdministrator(d, { token, name: 'Administración de ensayo F1', password: fixturePassword })).user.id;
  const person = (username, accessType, name, invitationToken) => store.enroll(d => registerIdentity(d, { username, accessType, name, password: fixturePassword, ...(invitationToken ? { invitationToken } : {}) })).user.id;
  const run = (userId, type, body) => store.update(d => execute(d, d.users.find(u => u.id === userId), type, body));
  const supervisor = (username, name) => person(username, 'DC', name, run(admin, 'INVITE_SUPERVISOR', { username }).invitationToken);
  const dc1 = supervisor('coord_f1', 'Consulta de reportes F1'), dc2 = supervisor('relevo_f1', 'Segundo acceso DC F1');
  const grant = (userId, scope = countryScope) => run(admin, 'SET_COORDINATION_ACCESS', { userId, version: store.read().coordinationAccesses.find(a => a.userId === userId)?.version ?? 0, active: true, scope, reason: 'Autorización sintética para comprobar F1.' });
  const area = { countryCode: 'PE', departmentCode: '20', provinceCode: '2001', districtCode: '200104', catalogVersion: administrativeMetadata.version };
  const representative = person('comunidad_f1', 'COM', 'Representación de ensayo F1');
  // INEI 2017, centro poblado 2001040001: reference point, not a verified delivery facility.
  const admission = run(representative, 'SUBMIT_COMMUNITY', { name: 'Comunidad de ensayo F1', zone: 'Sector de ensayo', population: null, administrativeArea: area, position: [-5.201467209999976, -80.62278888999998], reference: 'Castilla, Piura', locationConfirmed: true });
  const communeId = run(admin, 'REVIEW_ADMISSION', { id: admission.id, approve: true }).id;
  const ngo = person('ong_f1', 'ONG', 'ONG de ensayo F1');
  const ngoAdmission = run(ngo, 'SUBMIT_NGO', { name: 'ONG de ensayo F1', zone: 'Piura', contact: '999000001' }); run(admin, 'REVIEW_NGO', { id: ngoAdmission.id, approve: true });
  const warehouseId = run(ngo, 'SAVE_WAREHOUSE', { name: 'Almacén de ensayo F1', position: [-5.19, -80.63], reference: 'Origen sintético de prueba', locationConfirmed: true }).id;
  run(ngo, 'ADD_STOCK', { warehouseId, productId: 'frazada', quantity: 100 });
  const brigade = person('brigada_f1', 'BRI', 'Brigada de ensayo F1');
  const brigadeAdmission = run(brigade, 'SUBMIT_BRIGADE', { name: 'Brigada de ensayo F1', zone: 'Sector de ensayo', contact: '999000002' });
  const brigadeId = run(admin, 'REVIEW_BRIGADE', { id: brigadeAdmission.id, approve: true }).id;
  const profile = overrides => ({ name: 'Evento sintético F1', hazardType: 'SISMO', description: 'Escenario de ensayo; no representa una emergencia real.', scope: countryScope, location: { reference: 'Castilla', position: [...store.read().communes.find(c => c.id === communeId).position] }, source: { reference: 'Preparación controlada de pruebas F1', observedAt: null }, informationStatus: 'REPORTADA', communityIds: [communeId], ...overrides });
  const create = (overrides = {}, actor = admin) => run(actor, 'CREATE_EMERGENCY', profile(overrides)).id;
  const createLegacy = overrides => {
    const id = create(), values = profile(overrides);
    store.update(d => { const row = d.emergencies.find(e => e.id === id); Object.assign(row, values, { registrationVersion: 2, scope: resolveEmergencyScope(values.scope) }); delete row.districts; });
    return id;
  };
  const request = (emergencyId, quantity = 80) => run(representative, 'CREATE_REQUEST', { ...(emergencyId !== undefined ? { emergencyId } : {}), population: 10, situation: 'Necesidad sintética para validación F1.', justification: 'Ensayo controlado sin intervención real.', duplicateReason: 'Caso independiente de ensayo.', destinationConfirmed: true, destinationVersion: 1, lines: [{ productId: 'frazada', quantity }] }).id;
  const accept = requestId => { const proposal = store.read().proposals.find(p => p.requestId === requestId && p.state === 'PENDIENTE'); return run(ngo, 'DECIDE_PROPOSAL', { id: proposal.id, lines: proposal.lines }).id; };
  const prepare = assignmentId => run(ngo, 'PREPARE_DELIVERY', { id: assignmentId, confirmed: true, version: store.read().assignments.find(a => a.id === assignmentId).preparationVersion ?? 0 });
  const claim = (assignmentId, actor = brigade) => run(actor, 'CLAIM_DELIVERY', { id: assignmentId, version: store.read().assignments.find(a => a.id === assignmentId).preparationVersion ?? 0, capacityConfirmed: true }).id;
  const authorize = assignmentId => { prepare(assignmentId); return claim(assignmentId); };
  const deliver = dispatchId => {
    run(brigade, 'VERIFY_ROUTE', { id: dispatchId, available: true, source: 'Verificación sintética del ensayo', location: 'Origen de ensayo' });
    run(brigade, 'WITHDRAW', { id: dispatchId, complete: true }); run(brigade, 'ARRIVE', { id: dispatchId, location: 'Destino de ensayo' });
    const dispatch = store.read().dispatches.find(x => x.id === dispatchId);
    run(representative, 'RECEIVE', { id: dispatchId, final: true, observation: '', lines: dispatch.lines.map(l => ({ productId: l.productId, conforming: l.quantity, damaged: 0, missing: 0, wrong: 0, reason: '' })) });
  };
  return { directory, store, admin, dc1, dc2, representative, communeId, ngo, brigade, brigadeId, warehouseId, person, supervisor, grant, run, profile, create, createLegacy, request, accept, prepare, claim, authorize, deliver };
}
