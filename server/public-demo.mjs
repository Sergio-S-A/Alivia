import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import { openStore } from './database.mjs';
import { cleanUsernameState } from './clean-start.mjs';
import { activateAdministrator, registerIdentity } from './communities.mjs';
import { execute } from './model.mjs';
import { administrativeMetadata } from './administrative-territory.mjs';

export const publicDemoUsernames = { ADMIN: 'super_admin', COM: 'jose.ramos', ONG: 'pablo.rivas', BRI: 'diego.salazar', DC: 'ana.campos' };

// This initializer creates synthetic records in its own directory, never imports a local database.
export function preparePublicDemo(directory) {
  const target = resolve(directory);
  if (existsSync(target)) {
    if (!existsSync(join(target, 'state.sqlite'))) throw new Error('La carpeta de la demo ya existe sin una base válida. Usa una carpeta nueva.');
    const existing = new DatabaseSync(join(target, 'state.sqlite'), { readOnly: true });
    try {
      const settings = existing.prepare("SELECT key, value FROM settings WHERE key IN ('publicDemoVersion', 'trainingWorkspace')").all();
      const markers = Object.fromEntries(settings.map(({ key, value }) => [key, JSON.parse(value)]));
      if (markers.publicDemoVersion !== 1 || markers.trainingWorkspace !== true)
        throw new Error('Esta base no pertenece a la demostración pública. No se modificó.');
      return { created: false, users: existing.prepare('SELECT count(*) AS users FROM users').get().users };
    } finally { existing.close(); }
  }
  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(join(dirname(target), '.public-demo-'));
  const { state, token } = cleanUsernameState(publicDemoUsernames.ADMIN, { trainingWorkspace: true });
  const temporaryPassword = randomBytes(24).toString('hex');
  writeFileSync(join(staging, 'state.json'), JSON.stringify(state), { flag: 'wx', mode: 0o600 });
  const store = openStore(staging, { allowCreate: false });
  try {
    const admin = store.enroll(d => activateAdministrator(d, { token, name: 'Administración de demostración', password: temporaryPassword })).user.id;
    const run = (userId, type, payload) => store.update(d => execute(d, d.users.find(user => user.id === userId), type, payload));
    const person = (username, accessType, name, invitationToken) => store.enroll(d => registerIdentity(d, { username, accessType, name, password: temporaryPassword, ...(invitationToken ? { invitationToken } : {}) })).user.id;
    const area = { countryCode: 'PE', departmentCode: '20', provinceCode: '2001', districtCode: '200104', catalogVersion: administrativeMetadata.version };
    const community = (username, name, title, position) => {
      const owner = person(username, 'COM', name);
      const admission = run(owner, 'SUBMIT_COMMUNITY', { name: title, zone: 'Castilla', population: 40, administrativeArea: area, position, reference: 'Punto sintético para demostración en Castilla, Piura.', locationConfirmed: true });
      return { owner, id: run(admin, 'REVIEW_ADMISSION', { id: admission.id, approve: true }).id };
    };
    const primary = community('jose.ramos', 'José Ramos · demo', 'Comunidad Centro · demo', [-5.201467209999976, -80.62278888999998]);
    community('maria.torres', 'María Torres · demo', 'Comunidad Norte · demo', [-5.19, -80.62]);
    community('elena.vega', 'Elena Vega · demo', 'Comunidad Sur · demo', [-5.21, -80.62]);
    person('lucia.rojas', 'COM', 'Lucía Rojas · demo', run(primary.owner, 'INVITE_MEMBER', { username: 'lucia.rojas', permissions: ['requests'] }).invitationToken);
    const ngo = (username, name, title, position, contact) => {
      const owner = person(username, 'ONG', name);
      const admission = run(owner, 'SUBMIT_NGO', { name: title, zone: 'Piura', contact });
      run(admin, 'REVIEW_NGO', { id: admission.id, approve: true });
      const warehouse = run(owner, 'SAVE_WAREHOUSE', { name: `Almacén ${title}`, position, reference: 'Almacén sintético de demostración.', locationConfirmed: true }).id;
      run(owner, 'ADD_STOCK', { warehouseId: warehouse, productId: 'frazada', quantity: 100 });
      return owner;
    };
    const primaryNgo = ngo('pablo.rivas', 'Pablo Rivas · demo', 'Ayuda Solidaria · demo', [-5.19, -80.63], '999000001');
    ngo('rosa.medina', 'Rosa Medina · demo', 'Red Comunitaria · demo', [-5.195, -80.625], '999000002');
    person('nina.soto', 'ONG', 'Nina Soto · demo', run(primaryNgo, 'INVITE_NGO_MEMBER', { username: 'nina.soto', permissions: ['inventory', 'contributions', 'deliveries'] }).invitationToken);
    const brigade = (username, name, title, contact) => {
      const owner = person(username, 'BRI', name);
      const admission = run(owner, 'SUBMIT_BRIGADE', { name: title, zone: 'Piura', contact });
      run(admin, 'REVIEW_BRIGADE', { id: admission.id, approve: true });
      return owner;
    };
    const primaryBrigade = brigade('diego.salazar', 'Diego Salazar · demo', 'Brigada Centro · demo', '999000003');
    brigade('carmen.ruiz', 'Carmen Ruiz · demo', 'Brigada Norte · demo', '999000004');
    person('mateo.flores', 'BRI', 'Mateo Flores · demo', run(primaryBrigade, 'INVITE_BRIGADE_MEMBER', { username: 'mateo.flores', permissions: ['transfers'] }).invitationToken);
    person('ana.campos', 'DC', 'Ana Campos · demo', run(admin, 'INVITE_SUPERVISOR', { username: 'ana.campos' }).invitationToken);
    const emergencyId = run(admin, 'CREATE_EMERGENCY', { name: 'Simulacro de inundación en Piura', hazardType: 'INUNDACION', description: 'Escenario ficticio para probar Alivía; no representa una emergencia real.', scope: { level: 'COUNTRY', countryCode: 'PE' }, location: { reference: 'Castilla, Piura · referencia de demostración', position: [-5.201467209999976, -80.62278888999998] }, source: { reference: 'Escenario sintético de demostración', observedAt: null }, informationStatus: 'REPORTADA', communityIds: [primary.id] }).id;
    const requestId = run(primary.owner, 'CREATE_REQUEST', { emergencyId, population: 10, situation: 'Familias ficticias que necesitan abrigo durante el simulacro.', justification: 'Solicitud de demostración para probar el traslado y la recepción.', destinationConfirmed: true, destinationVersion: 1, lines: [{ productId: 'frazada', quantity: 8 }] }).id;
    const proposal = store.read().proposals.find(row => row.requestId === requestId && row.ngoId === store.read().users.find(user => user.id === primaryNgo).entityId && row.state === 'PENDIENTE');
    if (!proposal) throw new Error('No se pudo preparar el aporte de demostración.');
    const assignmentId = run(primaryNgo, 'DECIDE_PROPOSAL', { id: proposal.id, lines: proposal.lines }).id;
    run(primaryNgo, 'PREPARE_DELIVERY', { id: assignmentId, confirmed: true, version: 0 });
    const assignment = store.read().assignments.find(row => row.id === assignmentId);
    run(primaryBrigade, 'CLAIM_DELIVERY', { id: assignmentId, version: assignment.preparationVersion, capacityConfirmed: true });
    for (const account of store.accounts()) {
      const salt = randomBytes(16).toString('hex');
      store.configureAccount({ ...account, salt, passwordHash: scryptSync('123', salt, 64).toString('hex') }, { reason: 'Credencial pública de demostración; datos sintéticos.' });
    }
    store.update(d => { d.publicDemoVersion = 1; });
    if (store.read().users.length !== 12 || !store.integrity().ok) throw new Error('La demostración no quedó completa.');
  } finally { store.close(); }
  if (existsSync(target)) throw new Error('La carpeta de destino apareció durante la preparación. No se sustituyó.');
  renameSync(staging, target);
  return { created: true, users: 12 };
}
