import { supportPayload } from './helpers/operation-inputs.mjs';
import { piuraArea } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../apps/api/src/database.mjs';
import { cleanState } from '../apps/api/src/clean-start.mjs';
import {
  activateAdministrator,
  registerIdentity,
  communityView,
} from '../apps/api/src/communities.mjs';
import { execute, validateState, view } from '../apps/api/src/model.mjs';
import { createSeed } from '../apps/api/src/seed.mjs';
import { communityActor } from '../apps/api/src/community-access.mjs';
import { initializeNgoAccess } from '../apps/api/src/ngo-access.mjs';
import { initializeResponderAccess } from '../apps/api/src/responder-access.mjs';
import ExcelJS from 'exceljs';
import { manifest } from '../apps/api/src/documents.mjs';
import { routesWorkbook } from '../apps/api/src/report-documents.mjs';

const password = 'Solo-cuenta-sintetica-2026!';
const profile = {
  name: 'Comunidad de prueba',
  zone: 'Localidad de prueba',
  population: null,
  position: [-5.19, -80.63],
  reference: 'Referencia declarada para pruebas',
  locationConfirmed: true,
};
function fixture() {
  const { state, token } = cleanState('admin@example.test');
  const path = mkdtempSync(join(tmpdir(), 'alivia-community-'));
  writeFileSync(join(path, 'state.json'), JSON.stringify(state));
  const store = openStore(path, { allowCreate: false });
  const adminId = store.enroll((d) =>
    activateAdministrator(d, { token, name: 'Administración de prueba', password }),
  ).user.id;
  const person = (name, email) =>
    store.enroll((d) => registerIdentity(d, { name, email, password })).user.id;
  const run = (userId, type, body) =>
    store.update((d) =>
      execute(
        d,
        d.users.find((u) => u.id === userId),
        type,
        body,
      ),
    );
  const representativeId = person('Representante de prueba', 'rep@example.test');
  const admissionId = run(representativeId, 'SUBMIT_COMMUNITY', {
    ...profile,
    administrativeArea: piuraArea,
  }).id;
  const communeId = run(adminId, 'REVIEW_ADMISSION', { id: admissionId, approve: true }).id;
  return { store, adminId, representativeId, communeId, person, run };
}

test('inicio vacío reserva solo un admin, activa una vez y nunca crea ejemplos', () => {
  const { state, token } = cleanState('admin@example.test');
  for (const key of ['communes', 'ngos', 'brigades', 'requests', 'lots', 'emergencies'])
    assert.equal(state[key].length, 0);
  assert.equal(state.users.length, 1);
  assert.equal(state.users[0].active, false);
  assert.throws(
    () => activateAdministrator(state, { token: '0'.repeat(64), name: 'Prueba', password }),
    /configuración/,
  );
  activateAdministrator(state, { token, name: 'Prueba', password });
  assert.throws(
    () => activateAdministrator(state, { token, name: 'Otro', password }),
    /configuración/,
  );
  assert.equal(state.users[0].role, 'ADMIN');
  validateState(state);
});

test('alta por solicitud exige autorización y registra origen, autor y comunidad independiente', () => {
  const f = fixture();
  try {
    const d = f.store.read(),
      commune = d.communes[0],
      admission = d.admissions[0];
    assert.equal(commune.population, null);
    assert.equal(commune.representativeId, f.representativeId);
    assert.equal(commune.authorizedBy, f.adminId);
    assert.equal(admission.applicantId, f.representativeId);
    const other = f.person('Otro', 'other@example.test');
    assert.throws(
      () => f.run(other, 'REVIEW_ADMISSION', { id: admission.id, approve: true }),
      (e) => e.status === 403,
    );
    assert.throws(
      () =>
        f.run(other, 'SUBMIT_COMMUNITY', {
          administrativeArea: piuraArea,
          ...profile,
          name: 'Nombre distinto',
          position: [91, 0],
        }),
      /ubicación/,
    );
    assert.throws(
      () =>
        f.run(other, 'CREATE_REQUEST', {
          population: 1,
          situation: 'Prueba',
          justification: 'Prueba',
          lines: [{ productId: 'agua', quantity: 1 }],
          destinationConfirmed: true,
        }),
      (e) => e.status === 403,
    );
    const nextProfile = { ...profile, name: 'Comunidad por revisar' };
    const second = f.run(other, 'SUBMIT_COMMUNITY', {
      ...nextProfile,
      administrativeArea: piuraArea,
    });
    assert.throws(
      () => f.run(f.adminId, 'REVIEW_ADMISSION', { id: second.id, approve: false }),
      /motivo/,
    );
    f.run(f.adminId, 'REVIEW_ADMISSION', {
      id: second.id,
      approve: false,
      reason: 'Falta completar la revisión de prueba',
    });
    const own = view(f.store.queryScope(f.store.user(other)), f.store.user(other));
    assert.equal(own.admissions[0].reason, 'Falta completar la revisión de prueba');
    assert.ok(
      f.run(other, 'SUBMIT_COMMUNITY', { ...nextProfile, administrativeArea: piuraArea }).id,
      'puede enviar otra solicitud tras el rechazo',
    );
    assert.equal(f.store.queryScope(f.store.user(other)).users.length, 1);
  } finally {
    f.store.close();
  }
});

test('invitación de alta es específica, revocable, de un uso y evita una segunda aprobación', () => {
  const f = fixture();
  try {
    const invited = f.run(f.adminId, 'INVITE_COMMUNITY', { email: 'invited@example.test' });
    assert.throws(
      () =>
        f.store.enroll((d) =>
          registerIdentity(d, {
            name: 'Ajeno',
            email: 'ajeno@example.test',
            password,
            invitationToken: invited.invitationToken,
          }),
        ),
      (e) => e.status === 403,
    );
    const person = f.store.enroll((d) =>
      registerIdentity(d, {
        name: 'Invitado',
        email: 'invited@example.test',
        password,
        invitationToken: invited.invitationToken,
      }),
    ).user;
    const result = f.run(person.id, 'SUBMIT_COMMUNITY', {
      administrativeArea: piuraArea,
      ...profile,
      name: 'Segunda comunidad',
    });
    assert.equal(f.store.read().communes.find((c) => c.id === result.id).authorizedBy, f.adminId);
    assert.throws(
      () => f.run(person.id, 'ACCEPT_INVITATION', { token: invited.invitationToken }),
      (e) => e.status === 410,
    );
    const revoked = f.run(f.adminId, 'INVITE_COMMUNITY', { email: 'revoked@example.test' });
    f.run(f.adminId, 'REVOKE_INVITATION', { id: revoked.id });
    assert.throws(
      () =>
        f.store.enroll((d) =>
          registerIdentity(d, {
            name: 'Revocado',
            email: 'revoked@example.test',
            password,
            invitationToken: revoked.invitationToken,
          }),
        ),
      (e) => e.status === 410,
    );
    assert.ok(
      !JSON.stringify(communityView(f.store.read(), f.store.user(f.adminId))).includes('tokenHash'),
    );
  } finally {
    f.store.close();
  }
});

test('colaboradores obedecen permisos, no escalan y conservan autoría tras revocación', () => {
  const f = fixture();
  try {
    const invite = f.run(f.representativeId, 'INVITE_MEMBER', {
      email: 'member@example.test',
      permissions: ['requests'],
    });
    const memberId = f.store.enroll((d) =>
      registerIdentity(d, {
        name: 'Colaborador',
        email: 'member@example.test',
        password,
        invitationToken: invite.invitationToken,
      }),
    ).user.id;
    assert.throws(
      () =>
        f.run(memberId, 'INVITE_MEMBER', { email: 'next@example.test', permissions: ['members'] }),
      (e) => e.status === 403,
    );
    assert.throws(
      () =>
        f.run(memberId, 'SAVE_CENTER', {
          name: 'Centro',
          function: 'Recepción',
          position: profile.position,
          reference: 'Prueba',
          locationConfirmed: true,
        }),
      (e) => e.status === 403,
    );
    const requestId = f.run(memberId, 'CREATE_REQUEST', {
      emergencyId: null,
      population: 5,
      situation: 'Necesidad de prueba',
      justification: 'Prueba de autoría',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [{ productId: 'agua', quantity: 2 }],
    }).id;
    const member = f.store.read().memberships.find((m) => m.userId === memberId);
    f.run(f.representativeId, 'UPDATE_MEMBER', {
      id: member.id,
      version: member.version,
      active: false,
      permissions: [],
    });
    assert.equal(f.store.user(memberId).role, 'PENDING');
    assert.equal(f.store.user(memberId).authVersion, 1);
    assert.throws(
      () => f.run(memberId, 'CREATE_REQUEST', {}),
      (e) => [403, 422].includes(e.status),
    );
    const request = f.store.read().requests.find((r) => r.id === requestId);
    assert.equal(request.submittedBy.id, memberId);
    assert.equal(request.destination.confirmedBy, memberId);
    assert.equal(request.emergencyId, null);
    assert.equal(request.submittedBy.name, 'Colaborador');
    assert.equal(f.store.integrity().ok, true);
  } finally {
    f.store.close();
  }
});

test('centros no crean inventario y solicitudes retienen coordenadas aunque cambien comunidad o centro', () => {
  const f = fixture();
  try {
    const centerId = f.run(f.representativeId, 'SAVE_CENTER', {
      name: 'Centro de prueba',
      function: 'Recepción',
      position: [-5.2, -80.64],
      reference: 'Punto de prueba',
      locationConfirmed: true,
    }).id;
    const payload = {
      emergencyId: null,
      population: 4,
      situation: 'Necesidad de prueba',
      justification: 'Motivo',
      centerId,
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [{ productId: 'frazada', quantity: 3 }],
    };
    assert.throws(
      () =>
        f.run(f.representativeId, 'CREATE_REQUEST', { ...payload, destinationConfirmed: false }),
      /Confirma/,
    );
    const id = f.run(f.representativeId, 'CREATE_REQUEST', payload).id;
    f.run(f.representativeId, 'SAVE_CENTER', {
      id: centerId,
      version: 1,
      name: 'Centro modificado',
      function: 'Recepción',
      position: [-5.3, -80.7],
      reference: 'Otra referencia',
      locationConfirmed: true,
    });
    assert.throws(
      () =>
        f.run(f.representativeId, 'CREATE_REQUEST', {
          ...payload,
          duplicateReason: 'Necesidad adicional de prueba',
        }),
      /lugar de entrega cambió/,
    );
    f.run(f.representativeId, 'SET_CENTER_ACTIVE', { id: centerId, version: 2, active: false });
    const d = f.store.read();
    assert.equal(d.lots.length, 0);
    assert.equal(d.warehouses.length, 0);
    assert.deepEqual(d.requests.find((r) => r.id === id).destination.position, [-5.2, -80.64]);
    assert.throws(
      () =>
        f.run(f.representativeId, 'CREATE_REQUEST', {
          ...payload,
          duplicateReason: 'Nueva necesidad',
        }),
      /centro activo/,
    );
  } finally {
    f.store.close();
  }
});

test('el catálogo de funciones se publica y rechaza valores libres sin modificar registros', () => {
  const f = fixture();
  try {
    const catalog = view(
      f.store.queryScope(f.store.user(f.representativeId)),
      f.store.user(f.representativeId),
    ).centerFunctions;
    assert.deepEqual(catalog, ['Recepción', 'Distribución']);
    for (const purpose of catalog)
      f.run(f.representativeId, 'SAVE_CENTER', {
        name: `Centro de ${purpose}`,
        function: purpose,
        position: profile.position,
        reference: 'Referencia de prueba',
        locationConfirmed: true,
      });
    const before = f.store.read();
    for (const purpose of ['Parque', 'XD', 'Recepcion', '', null, ['Acopio']]) {
      assert.throws(
        () =>
          f.run(f.representativeId, 'SAVE_CENTER', {
            name: 'Centro de prueba',
            function: purpose,
            position: profile.position,
            reference: 'Referencia de prueba',
            locationConfirmed: true,
          }),
        (error) => error.status === 422 && Boolean(error.fields.function),
      );
      assert.deepEqual(f.store.read(), before);
    }
    const center = before.centers[0];
    assert.throws(
      () =>
        f.run(f.representativeId, 'SAVE_CENTER', {
          id: center.id,
          version: center.version,
          name: center.name,
          function: 'Función inventada',
          position: profile.position,
          reference: 'Referencia de prueba',
          locationConfirmed: true,
        }),
      (error) => error.status === 422,
    );
    assert.deepEqual(f.store.read(), before);
  } finally {
    f.store.close();
  }
});

test('datos de comunidad señalan solo campos inválidos y conservan población desconocida y coordenadas negativas', () => {
  const f = fixture();
  try {
    const before = f.store.read();
    for (const population of [-1, 0, 1.5, '12', undefined, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(
        () => f.run(f.representativeId, 'UPDATE_COMMUNITY', { ...profile, version: 1, population }),
        (error) => error.status === 422 && Object.keys(error.fields).join() === 'population',
      );
      assert.deepEqual(f.store.read(), before);
    }
    for (const field of ['name', 'zone', 'reference']) {
      assert.throws(
        () =>
          f.run(f.representativeId, 'UPDATE_COMMUNITY', { ...profile, version: 1, [field]: '   ' }),
        (error) => error.status === 422 && Object.keys(error.fields).join() === field,
      );
      assert.deepEqual(f.store.read(), before);
    }
    for (const position of [
      [91, -80],
      [-5, -181],
      ['-5', -80],
    ]) {
      assert.throws(
        () => f.run(f.representativeId, 'UPDATE_COMMUNITY', { ...profile, version: 1, position }),
        (error) => error.status === 422 && Object.keys(error.fields).join() === 'position',
      );
      assert.deepEqual(f.store.read(), before);
    }
    f.run(f.representativeId, 'UPDATE_COMMUNITY', {
      ...profile,
      version: 1,
      name: 'Comunidad Ñawi 12 – Sector A',
      population: 1,
    });
    f.run(f.representativeId, 'UPDATE_COMMUNITY', { ...profile, version: 2 });
    const commune = f.store.read().communes.find((c) => c.id === f.communeId);
    assert.equal(commune.population, null);
    assert.deepEqual(commune.position, profile.position);
  } finally {
    f.store.close();
  }
});

test('funciones antiguas se conservan hasta elegir una función válida al editar', () => {
  const f = fixture();
  try {
    const centerId = f.run(f.representativeId, 'SAVE_CENTER', {
      name: 'Centro anterior',
      function: 'Recepción',
      position: profile.position,
      reference: 'Referencia de prueba',
      locationConfirmed: true,
    }).id;
    f.store.update((d) => {
      d.centers.find((c) => c.id === centerId).function = 'Valor libre anterior';
    });
    const before = f.store.read().centers.find((c) => c.id === centerId);
    assert.equal(
      view(f.store.queryScope(f.store.user(f.representativeId)), f.store.user(f.representativeId))
        .centers[0].function,
      'Valor libre anterior',
    );
    assert.throws(
      () =>
        f.run(f.representativeId, 'SAVE_CENTER', {
          id: centerId,
          version: 1,
          name: before.name,
          function: before.function,
          position: profile.position,
          reference: 'Referencia de prueba',
          locationConfirmed: true,
        }),
      (error) => error.status === 422,
    );
    f.run(f.representativeId, 'SAVE_CENTER', {
      id: centerId,
      version: 1,
      name: before.name,
      function: 'Distribución',
      position: profile.position,
      reference: 'Referencia de prueba',
      locationConfirmed: true,
    });
    const after = f.store.read().centers.find((c) => c.id === centerId);
    assert.equal(after.id, before.id);
    assert.deepEqual(after.position, before.position);
    assert.equal(after.function, 'Distribución');
    assert.equal(after.version, 2);
  } finally {
    f.store.close();
  }
});

test('cambio de representante y aislamiento entre comunidades preservan permisos y privacidad', () => {
  const f = fixture();
  try {
    const invited = f.run(f.representativeId, 'INVITE_MEMBER', {
      email: 'successor@example.test',
      permissions: [],
    });
    const nextId = f.store.enroll((d) =>
      registerIdentity(d, {
        name: 'Sucesor',
        email: 'successor@example.test',
        password,
        invitationToken: invited.invitationToken,
      }),
    ).user.id;
    const membership = f.store.read().memberships.find((m) => m.userId === nextId);
    assert.throws(
      () =>
        f.run(f.representativeId, 'TRANSFER_REPRESENTATIVE', {
          communeId: f.communeId,
          membershipId: membership.id,
          version: 1,
          reason: 'Cambio',
        }),
      (e) => e.status === 403,
    );
    f.run(f.adminId, 'TRANSFER_REPRESENTATIVE', {
      communeId: f.communeId,
      membershipId: membership.id,
      version: 1,
      reason: 'Cambio autorizado',
    });
    assert.equal(f.store.read().communes[0].representativeId, nextId);
    assert.deepEqual(
      communityActor(f.store.read(), f.store.user(f.representativeId)).permissions,
      [],
    );
    const strangerId = f.person('Persona ajena', 'stranger@example.test');
    const privateView = view(
      f.store.queryScope(f.store.user(strangerId)),
      f.store.user(strangerId),
    );
    assert.equal(privateView.communes.length, 0);
    assert.equal(privateView.team.length, 0);
    assert.equal(privateView.invitations.length, 0);
    assert.equal(privateView.admissions.length, 0);
  } finally {
    f.store.close();
  }
});

test('esquema 2 migra con respaldo y conserva todas las operaciones previas', () => {
  const path = mkdtempSync(join(tmpdir(), 'alivia-migrate-access-'));
  const initial = createSeed();
  writeFileSync(join(path, 'state.json'), JSON.stringify(initial));
  const first = openStore(path);
  first.close();
  const raw = new DatabaseSync(join(path, 'state.sqlite'));
  raw.exec(
    'DROP TABLE responderInvitations; DROP TABLE brigadeAdmissions; DROP TABLE brigadeMemberships; DROP TABLE supervisionAccesses; DROP TABLE loginAliases; DROP TABLE ngoMemberships; DROP TABLE ngoAdmissions; DROP TABLE ngoInvitations; DROP TABLE memberships; DROP TABLE admissions; DROP TABLE invitations; DROP TABLE centers; PRAGMA user_version=2;',
  );
  raw.close();
  const reopened = openStore(path);
  try {
    assert.deepEqual(reopened.read(), initial);
    assert.equal(reopened.integrity().schemaVersion, 7);
    assert.ok(readdirSync(path).some((x) => x.startsWith('before-schema-3')));
  } finally {
    reopened.close();
  }
});

test('superadmin puede recuperar la representación sin colaboradores previos mediante invitación personal', () => {
  const f = fixture();
  try {
    const invite = f.run(f.adminId, 'INVITE_REPRESENTATIVE', {
      communeId: f.communeId,
      email: 'replacement@example.test',
      reason: 'Relevo autorizado de prueba',
    });
    const replacementId = f.store.enroll((d) =>
      registerIdentity(d, {
        name: 'Relevo de prueba',
        email: 'replacement@example.test',
        password,
        invitationToken: invite.invitationToken,
      }),
    ).user.id;
    assert.equal(f.store.read().communes[0].representativeId, replacementId);
    assert.equal(f.store.read().communes[0].id, f.communeId);
    assert.deepEqual(
      communityActor(f.store.read(), f.store.user(f.representativeId)).permissions,
      [],
    );
    assert.throws(
      () => f.run(f.representativeId, 'SAVE_CENTER', {}),
      (e) => e.status === 403,
    );
    assert.throws(
      () => f.run(replacementId, 'ACCEPT_INVITATION', { token: invite.invitationToken }),
      (e) => e.status === 410,
    );
  } finally {
    f.store.close();
  }
});

test('solicitud sin emergencia conserva compromiso directo, reserva, retiro, llegada, recepción y destino en exportables', async () => {
  const f = fixture();
  try {
    const seed = createSeed();
    f.store.update((d) => {
      d.ngos = seed.ngos;
      d.warehouses = seed.warehouses;
      d.brigades = seed.brigades;
      d.users.push(...seed.users.filter((u) => ['ONG', 'BRI'].includes(u.role)));
      initializeNgoAccess(d);
      initializeResponderAccess(d);
      d.lots = seed.lots.map((l) => ({ ...l, reserved: 0 }));
      // Synthetic graph for a domain test, never imported into the clean installation.
      const warehouseId = d.warehouses[0].id;
      d.graph = {
        nodes: [
          { id: warehouseId, position: d.warehouses[0].position },
          { id: f.communeId, position: d.communes[0].position },
        ],
        endpoints: {},
        edges: [{ id: 'test-road', from: warehouseId, to: f.communeId, distance: 1 }],
        source: 'Grafo sintético de prueba',
      };
    });
    const requestId = f.run(f.representativeId, 'CREATE_REQUEST', {
      emergencyId: null,
      population: 2,
      situation: 'Prueba de flujo',
      justification: 'Motivo de prueba',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [{ productId: 'frazada', quantity: 2 }],
    }).id;
    let d = f.store.read();
    const warehouse = d.warehouses[0];
    const ngo = d.users.find((u) => u.entityId === warehouse.ngoId),
      brigade = d.users.find((u) => u.role === 'BRI');
    const assignmentId = f.run(
      ngo.id,
      'COMMIT_SUPPORT',
      supportPayload(d, requestId, warehouse.id),
    ).id;
    f.run(ngo.id, 'PREPARE_DELIVERY', { id: assignmentId, confirmed: true, version: 0 });
    const dispatchId = f.run(brigade.id, 'CLAIM_DELIVERY', {
      id: assignmentId,
      version: 1,
      capacityConfirmed: true,
    }).id;
    f.run(brigade.id, 'VERIFY_ROUTE', {
      id: dispatchId,
      available: true,
      source: 'Verificación sintética de prueba',
      location: 'Origen de prueba',
    });
    f.run(brigade.id, 'WITHDRAW', { id: dispatchId, complete: true });
    f.run(brigade.id, 'ARRIVE', { id: dispatchId });
    d = f.store.read();
    assert.equal(d.receipts.length, 0);
    f.run(f.representativeId, 'RECEIVE', {
      id: dispatchId,
      lines: [{ productId: 'frazada', conforming: 2, damaged: 0, wrong: 0, missing: 0 }],
    });
    const request = view(f.store.read(), f.store.user(f.representativeId)).requests.find(
      (r) => r.id === requestId,
    );
    assert.equal(request.state, 'ATENDIDA');
    assert.equal(request.emergencyId, null);
    assert.equal(f.store.integrity().ok, true);
    f.run(f.representativeId, 'UPDATE_COMMUNITY', {
      ...profile,
      version: 1,
      name: 'Nombre nuevo',
      position: [-5.4, -80.8],
      reference: 'Dirección nueva',
    });
    d = f.store.read();
    const dispatched = d.dispatches.find((x) => x.id === dispatchId),
      receipt = d.receipts.find((r) => r.dispatchId === dispatchId);
    const visible = view(d, brigade);
    assert.deepEqual(visible.dispatches[0].destination.position, profile.position);
    assert.equal(visible.requests[0].submittedBy.id, f.representativeId);
    const document = new ExcelJS.Workbook();
    await document.xlsx.load(await manifest(d, dispatched, receipt));
    assert.match(document.getWorksheet('Manifiesto').getCell('B6').value, /Comunidad de prueba/);
    assert.match(document.getWorksheet('Manifiesto').getCell('B6').value, /-5.19, -80.63/);
    const routes = new ExcelJS.Workbook();
    await routes.xlsx.load(await routesWorkbook(d, [dispatched]));
    assert.equal(routes.getWorksheet('Rutas').getCell('I5').value, 'Comunidad de prueba');
    assert.equal(routes.getWorksheet('Rutas').getCell('J5').value, profile.position[0]);
    assert.equal(routes.getWorksheet('Rutas').getCell('K5').value, profile.position[1]);
  } finally {
    f.store.close();
  }
});

test('retirar accesos conserva registros, desactiva credenciales y no puede ejecutarse sobre el inicio nuevo', () => {
  const path = mkdtempSync(join(tmpdir(), 'alivia-retire-access-')),
    store = openStore(path);
  try {
    const before = store.read(),
      user = before.users[0];
    store.configureAccount({
      userId: user.id,
      email: user.email,
      active: true,
      salt: user.salt,
      passwordHash: user.passwordHash,
    });
    const result = store.retireAccess('operador-prueba', 'Inicio limpio de prueba');
    assert.equal(result.retired, before.users.filter((u) => u.active).length);
    assert.equal(result.activeUsers, 0);
    const after = store.read();
    for (const key of [
      'communes',
      'requests',
      'lots',
      'dispatches',
      'receipts',
      'reports',
      'assignments',
    ])
      assert.deepEqual(after[key], before[key]);
    assert.equal(after.users.length, before.users.length);
    assert.equal(store.credential(user.id).active, false);
    assert.deepEqual(after.audit.slice(0, before.audit.length), before.audit);
    assert.throws(
      () => store.update((d) => execute(d, d.users[0], 'CREATE_REQUEST', {})),
      (e) => e.status === 401,
    );
  } finally {
    store.close();
  }
  const f = fixture();
  try {
    assert.throws(() => f.store.retireAccess('operador-prueba', 'No aplicable'), /accesos legados/);
    assert.equal(f.store.user(f.adminId).active, true);
  } finally {
    f.store.close();
  }
});

test('colaborador recepcionista con permiso receipts puede confirmar entregas con evidencia y otros roles sin receipts reciben 403', () => {
  const f = fixture();
  try {
    const seed = createSeed();
    f.store.update((d) => {
      d.ngos = seed.ngos;
      d.warehouses = seed.warehouses;
      d.brigades = seed.brigades;
      d.users.push(...seed.users.filter((u) => ['ONG', 'BRI'].includes(u.role)));
      initializeNgoAccess(d);
      initializeResponderAccess(d);
      d.lots = seed.lots.map((l) => ({ ...l, reserved: 0 }));
      const warehouseId = d.warehouses[0].id;
      d.graph = {
        nodes: [
          { id: warehouseId, position: d.warehouses[0].position },
          { id: f.communeId, position: d.communes[0].position },
        ],
        endpoints: {},
        edges: [{ id: 'test-road-receipts', from: warehouseId, to: f.communeId, distance: 1 }],
        source: 'Grafo sintético de prueba',
      };
    });

    const inviteGestor = f.run(f.representativeId, 'INVITE_MEMBER', {
      email: 'gestor-sin-recepcion@example.test',
      permissions: ['requests', 'centers'],
    });
    const gestorId = f.store.enroll((d) =>
      registerIdentity(d, {
        name: 'Gestor Solicitudes',
        email: 'gestor-sin-recepcion@example.test',
        password,
        invitationToken: inviteGestor.invitationToken,
      }),
    ).user.id;

    const inviteRecepcionista = f.run(f.representativeId, 'INVITE_MEMBER', {
      email: 'recepcionista@example.test',
      permissions: ['receipts'],
    });
    const recepcionistaId = f.store.enroll((d) =>
      registerIdentity(d, {
        name: 'Pepito Recepcionista',
        email: 'recepcionista@example.test',
        password,
        invitationToken: inviteRecepcionista.invitationToken,
      }),
    ).user.id;

    const requestId = f.run(gestorId, 'CREATE_REQUEST', {
      emergencyId: null,
      population: 3,
      situation: 'Prueba de recepción por rol',
      justification: 'Validación de rol recepcionista',
      destinationConfirmed: true,
      destinationVersion: 1,
      lines: [{ productId: 'frazada', quantity: 2 }],
    }).id;

    const d = f.store.read();
    const warehouse = d.warehouses[0];
    const ngo = d.users.find((u) => u.entityId === warehouse.ngoId);
    const brigade = d.users.find((u) => u.role === 'BRI');
    const assignmentId = f.run(
      ngo.id,
      'COMMIT_SUPPORT',
      supportPayload(d, requestId, warehouse.id),
    ).id;
    f.run(ngo.id, 'PREPARE_DELIVERY', { id: assignmentId, confirmed: true, version: 0 });
    const dispatchId = f.run(brigade.id, 'CLAIM_DELIVERY', {
      id: assignmentId,
      version: 1,
      capacityConfirmed: true,
    }).id;
    f.run(brigade.id, 'VERIFY_ROUTE', {
      id: dispatchId,
      available: true,
      source: 'Verificación de prueba',
      location: 'Origen de prueba',
    });
    f.run(brigade.id, 'WITHDRAW', { id: dispatchId, complete: true });
    f.run(brigade.id, 'ARRIVE', { id: dispatchId });

    // Collaborator without 'receipts' gets 403
    assert.throws(
      () =>
        f.run(gestorId, 'RECEIVE', {
          id: dispatchId,
          lines: [{ productId: 'frazada', conforming: 2, damaged: 0, wrong: 0, missing: 0 }],
        }),
      (error) => error.status === 403,
    );

    // Collaborator with 'receipts' (Recepcionista) succeeds and records evidence
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    f.run(recepcionistaId, 'RECEIVE', {
      id: dispatchId,
      lines: [{ productId: 'frazada', conforming: 2, damaged: 0, wrong: 0, missing: 0 }],
      observation: 'Entrega verificada por recepcionista.',
      evidence: { name: 'evidencia-entrega.png', data: tinyPng },
    });
    const receipt = f.store.read().receipts.find((r) => r.dispatchId === dispatchId);
    assert.ok(receipt);
    assert.equal(receipt.confirmedBy, 'Pepito Recepcionista');
    assert.equal(receipt.evidence?.name, 'evidencia-entrega.png');
  } finally {
    f.store.close();
  }
});
