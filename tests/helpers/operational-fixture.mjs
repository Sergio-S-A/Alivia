import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../../apps/api/src/database.mjs';
import { cleanUsernameState } from '../../apps/api/src/clean-start.mjs';
import { activateAdministrator, registerIdentity } from '../../apps/api/src/communities.mjs';
import { balance, execute, stock } from '../../apps/api/src/model.mjs';
import { randomUUID } from 'node:crypto';
import { piuraArea, supportPayload } from './operation-inputs.mjs';

export const fixturePassword = 'Solo-pruebas-emergencias-2026!';
export function operationalFixture({ trainingWorkspace = true, simulated = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'alivia-f1-'));
  const { state, token } = cleanUsernameState('admin_f1', { trainingWorkspace });
  state.simulatedOperations = simulated;
  writeFileSync(join(directory, 'state.json'), JSON.stringify(state), { mode: 0o600 });
  const store = openStore(directory, { allowCreate: false });
  const admin = store.enroll((d) =>
    activateAdministrator(d, {
      token,
      name: 'Administración de ensayo F1',
      password: fixturePassword,
    }),
  ).user.id;
  const person = (username, accessType, name, invitationToken) =>
    store.enroll((d) =>
      registerIdentity(d, {
        username,
        accessType,
        name,
        password: fixturePassword,
        ...(invitationToken ? { invitationToken } : {}),
      }),
    ).user.id;
  const run = (userId, type, body) =>
    store.update((d) =>
      execute(
        d,
        d.users.find((u) => u.id === userId),
        type,
        body,
      ),
    );
  const area = piuraArea;
  const representative = person('comunidad_f1', 'COM', 'Representación de ensayo F1');
  // INEI 2017, centro poblado 2001040001: reference point, not a verified delivery facility.
  const admission = run(representative, 'SUBMIT_COMMUNITY', {
    name: 'Comunidad de ensayo F1',
    zone: 'Sector de ensayo',
    population: null,
    administrativeArea: area,
    position: [-5.201467209999976, -80.62278888999998],
    reference: 'Castilla, Piura',
    locationConfirmed: true,
  });
  const communeId = run(admin, 'REVIEW_ADMISSION', { id: admission.id, approve: true }).id;
  const ngo = person('ong_f1', 'ONG', 'ONG de ensayo F1');
  const ngoAdmission = run(ngo, 'SUBMIT_NGO', {
    name: 'ONG de ensayo F1',
    contact: '999000001',
    administrativeArea: area,
  });
  run(admin, 'REVIEW_NGO', { id: ngoAdmission.id, approve: true });
  const warehouseId = run(ngo, 'SAVE_WAREHOUSE', {
    name: 'Almacén de ensayo F1',
    position: [-5.19, -80.63],
    reference: 'Origen sintético de prueba',
    locationConfirmed: true,
  }).id;
  run(ngo, 'ADD_STOCK', { warehouseId, productId: 'frazada', quantity: 100 });
  const brigade = person('brigada_f1', 'BRI', 'Brigada de ensayo F1');
  const brigadeAdmission = run(brigade, 'SUBMIT_BRIGADE', {
    name: 'Brigada de ensayo F1',
    zone: 'Sector de ensayo',
    contact: '999000002',
    administrativeArea: area,
  });
  const brigadeId = run(admin, 'REVIEW_BRIGADE', { id: brigadeAdmission.id, approve: true }).id;
  const create = (overrides = {}) =>
    store.update((d) => {
      const id = randomUUID();
      d.emergencies.push({
        id,
        name: 'Registro histórico',
        state: 'ACTIVA',
        startAt: new Date().toISOString(),
        ...overrides,
      });
      return id;
    });
  const request = (legacyEventId, quantity = 80) =>
    store.update((d) => {
      const id = execute(
        d,
        d.users.find((u) => u.id === representative),
        'CREATE_REQUEST',
        {
          population: 10,
          situation: 'Necesidad sintética para verificar la entrega.',
          duplicateReason: 'Caso independiente en la prueba.',
          destinationConfirmed: true,
          destinationVersion: 1,
          lines: [{ productId: 'frazada', quantity }],
        },
      ).id;
      // Algunas pruebas cargan una solicitud creada por una versión anterior.
      if (legacyEventId) d.requests.find((row) => row.id === id).emergencyId = legacyEventId;
      return id;
    });
  const accept = (requestId) => {
    const snapshot = store.read();
    const request = snapshot.requests.find((row) => row.id === requestId);
    const ngoId = snapshot.users.find((user) => user.id === ngo).entityId;
    const lines = balance(snapshot, request)
      .map((row) => ({
        productId: row.productId,
        quantity: Math.min(
          row.unassigned,
          stock(snapshot, ngoId, row.productId, warehouseId).available,
        ),
      }))
      .filter((line) => line.quantity > 0);
    return run(ngo, 'COMMIT_SUPPORT', supportPayload(snapshot, requestId, warehouseId, lines)).id;
  };
  const prepare = (assignmentId) =>
    run(ngo, 'PREPARE_DELIVERY', {
      id: assignmentId,
      confirmed: true,
      version: store.read().assignments.find((a) => a.id === assignmentId).preparationVersion ?? 0,
    });
  const claim = (assignmentId, actor = brigade) =>
    run(actor, 'CLAIM_DELIVERY', {
      id: assignmentId,
      version: store.read().assignments.find((a) => a.id === assignmentId).preparationVersion ?? 0,
      capacityConfirmed: true,
    }).id;
  const authorize = (assignmentId) => {
    prepare(assignmentId);
    return claim(assignmentId);
  };
  const deliver = (dispatchId) => {
    run(brigade, 'VERIFY_ROUTE', {
      id: dispatchId,
      available: true,
      source: 'Verificación sintética del ensayo',
      location: 'Origen de ensayo',
    });
    run(brigade, 'WITHDRAW', { id: dispatchId, complete: true });
    run(brigade, 'ARRIVE', { id: dispatchId, location: 'Destino de ensayo' });
    const dispatch = store.read().dispatches.find((x) => x.id === dispatchId);
    run(representative, 'RECEIVE', {
      id: dispatchId,
      final: true,
      observation: '',
      lines: dispatch.lines.map((l) => ({
        productId: l.productId,
        conforming: l.quantity,
        damaged: 0,
        missing: 0,
        wrong: 0,
        reason: '',
      })),
    });
  };
  return {
    directory,
    store,
    admin,
    representative,
    communeId,
    ngo,
    brigade,
    brigadeId,
    warehouseId,
    person,
    run,
    create,
    request,
    accept,
    prepare,
    claim,
    authorize,
    deliver,
  };
}
