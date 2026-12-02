import { piuraArea } from './helpers/operation-inputs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { operationalFixture, fixturePassword } from './helpers/operational-fixture.mjs';
import { view } from '../apps/api/src/model.mjs';
import { projectWorkspace, workspaceLocation } from '../apps/api/src/workspace.mjs';
import { clientModuleUrl } from './helpers/client-module.mjs';
const { supportMaximum } = await import(
  clientModuleUrl(new URL('../apps/web/src/ngo-workflow.ts', import.meta.url))
);

function actor(d, id) {
  return d.users.find((u) => u.id === id);
}
function secondBrigade(f) {
  const user = f.person('segunda_brigada', 'BRI', 'Segunda brigada de regresión');
  const admission = f.run(user, 'SUBMIT_BRIGADE', {
    administrativeArea: piuraArea,
    name: 'Segundo equipo',
    zone: 'Zona de prueba',
    contact: '999000009',
  });
  f.run(f.admin, 'REVIEW_BRIGADE', { id: admission.id, approve: true });
  return user;
}

test('ONG elige una solicitud no propuesta, respetando saldo, stock y topes sin reservar dos veces', () => {
  const f = operationalFixture();
  try {
    const request = f.request(f.create(), 8);
    f.store.update((d) => {
      d.proposals = [];
      d.caps[`${actor(d, f.ngo).entityId}:frazada`] = 3;
    });
    const snapshot = f.store.read(),
      user = actor(snapshot, f.ngo);
    assert.ok(view(snapshot, user).requests.some((r) => r.id === request));
    const scoped = view(f.store.queryScope(user), user);
    assert.ok(scoped.requests.some((r) => r.id === request));
    assert.equal(scoped.proposals.length, 0);
    const body = (quantity) => ({
      id: request,
      version: 1,
      warehouseId: f.warehouseId,
      lines: [{ productId: 'frazada', quantity }],
    });
    assert.throws(
      () => f.run(f.ngo, 'COMMIT_SUPPORT', body(4)),
      (e) => e.status === 409,
    );
    assert.deepEqual(f.store.read(), snapshot);
    const assignment = f.run(f.ngo, 'COMMIT_SUPPORT', body(3));
    let d = f.store.read();
    assert.equal(d.lots[0].reserved, 3);
    assert.equal(d.lots[0].physical, 100);
    assert.equal(d.proposals.find((p) => p.assignmentId === assignment.id).source, 'ELECCION_ONG');
    assert.throws(
      () => f.run(f.ngo, 'COMMIT_SUPPORT', body(1)),
      (e) => e.status === 409,
    );
    assert.throws(
      () => f.run(f.representative, 'COMMIT_SUPPORT', body(1)),
      (e) => e.status === 403,
    );
    assert.equal(f.store.read().assignments.length, 1);
  } finally {
    f.store.close();
  }
});

test('preparar publica sin brigada ni custodia; solo la brigada asume y luego retira', () => {
  const f = operationalFixture();
  try {
    const assignment = f.accept(f.request(f.create(), 4));
    f.prepare(assignment);
    let d = f.store.read();
    assert.equal(d.dispatches.length, 0);
    assert.equal(d.lots[0].physical, 100);
    assert.equal(d.lots[0].reserved, 4);
    const brigade = actor(d, f.brigade),
      visible = view(f.store.queryScope(brigade), brigade);
    assert.equal(visible.availablePickups.length, 1);
    assert.equal(visible.lots.length, 0);
    assert.equal(visible.stock.length, 0);
    assert.equal(visible.availablePickups[0].lines[0].quantity, 4);
    assert.equal('allocations' in visible.availablePickups[0].lines[0], false);
    assert.throws(
      () => f.run(f.ngo, 'AUTHORIZE', { id: assignment, brigadeId: f.brigadeId }),
      (e) => e.status === 403,
    );
    assert.throws(
      () => f.run(f.ngo, 'CLAIM_DELIVERY', { id: assignment, version: 1, capacityConfirmed: true }),
      (e) => e.status === 403,
    );
    const dispatch = f.claim(assignment);
    d = f.store.read();
    assert.ok(d.dispatches[0].acceptedAt);
    assert.equal(d.dispatches[0].brigadeId, f.brigadeId);
    assert.equal(d.lots[0].physical, 100);
    assert.equal(d.lots[0].reserved, 4);
    assert.equal(d.dispatches[0].withdrawnAt, undefined);
    assert.deepEqual(
      view(d, actor(d, f.brigade)).dispatches[0].custody.lines.map((l) => l.quantity),
      [0],
    );
    assert.throws(
      () =>
        f.run(f.ngo, 'REASSIGN_DISPATCH', {
          id: dispatch,
          brigadeId: 'otra',
          reason: 'Intento de asignación',
        }),
      (e) => e.status === 403,
    );
    f.deliver(dispatch);
    assert.equal(f.store.read().receipts[0].state, 'CONFORME');
  } finally {
    f.store.close();
  }
});

test('reclamar exige capacidad declarada, permisos y versión; caducidad y liberación impiden asumir', () => {
  const f = operationalFixture();
  try {
    const assignment = f.accept(f.request(f.create(), 4));
    f.prepare(assignment);
    const body = { id: assignment, version: 1, capacityConfirmed: false };
    assert.throws(
      () => f.run(f.brigade, 'CLAIM_DELIVERY', body),
      (e) => e.status === 422,
    );
    assert.throws(
      () => f.run(f.brigade, 'CLAIM_DELIVERY', { ...body, version: 0, capacityConfirmed: true }),
      (e) => e.status === 409,
    );
    const invite = f.run(f.brigade, 'INVITE_BRIGADE_MEMBER', {
      username: 'lector_brigada',
      permissions: [],
    });
    const reader = f.person('lector_brigada', 'BRI', 'Consulta', invite.invitationToken);
    assert.throws(
      () => f.run(reader, 'CLAIM_DELIVERY', { ...body, capacityConfirmed: true }),
      (e) => e.status === 403,
    );
    f.store.update((d) => {
      d.lots.find((l) => l.reserved > 0).expiry = '2000-01-01';
    });
    assert.throws(
      () => f.claim(assignment),
      (e) => e.status === 409,
    );
    f.run(f.ngo, 'RESOLVE_RESERVATION', {
      id: assignment,
      mode: 'RELEASE',
      reason: 'No utilizable',
    });
    const d = f.store.read();
    assert.equal(view(d, actor(d, f.brigade)).availablePickups.length, 0);
    assert.throws(
      () => f.claim(assignment),
      (e) => e.status === 409,
    );
  } finally {
    f.store.close();
  }
});

test('asignación antigua requiere aceptación explícita y no reutiliza la verificación de otra brigada', () => {
  const f = operationalFixture();
  try {
    const other = secondBrigade(f),
      assignment = f.accept(f.request(f.create(), 4)),
      dispatch = f.authorize(assignment);
    f.store.update((d) => {
      const a = d.assignments.find((a) => a.id === assignment),
        x = d.dispatches.find((x) => x.id === dispatch);
      delete a.preparedAt;
      delete a.preparationVersion;
      delete x.acceptedAt;
      delete x.acceptedBy;
      x.routeVerification = {
        at: new Date().toISOString(),
        available: true,
        source: 'Revisión antigua',
      };
      x.state = 'INTERRUMPIDO';
      x.resumeState = 'AUTORIZADO';
      x.incidents = [
        {
          id: 'pausa-antigua',
          kind: 'INTERRUPCION',
          reason: 'Pausa anterior al retiro',
          location: 'Origen',
        },
      ];
    });
    assert.throws(
      () =>
        f.run(f.brigade, 'VERIFY_ROUTE', {
          id: dispatch,
          available: true,
          source: 'No aceptado',
          location: 'Origen',
        }),
      (e) => e.status === 409,
    );
    assert.throws(
      () => f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true }),
      (e) => e.status === 409,
    );
    const before = f.store.read().dispatches[0],
      result = f.claim(assignment, other),
      after = f.store.read().dispatches[0];
    assert.equal(result, dispatch);
    assert.equal(after.routeVerification, null);
    assert.equal(after.withdrawnAt, undefined);
    assert.deepEqual(after.destination, before.destination);
    assert.deepEqual(after.lines, before.lines);
    assert.notEqual(after.brigadeId, before.brigadeId);
    assert.equal(f.store.read().dispatches.length, 1);
    assert.equal(after.state, 'INTERRUMPIDO');
    assert.deepEqual(after.incidents, before.incidents);
    f.run(f.ngo, 'PREPARE_DELIVERY', { id: assignment, confirmed: true, version: 0 });
    f.run(other, 'VERIFY_ROUTE', {
      id: dispatch,
      available: true,
      source: 'Nueva comprobación',
      location: 'Origen',
    });
    f.run(other, 'RESUME_DISPATCH', {
      id: dispatch,
      reason: 'Acceso comprobado',
      location: 'Origen',
    });
    f.run(other, 'WITHDRAW', { id: dispatch, complete: true });
    assert.equal(f.store.read().dispatches[0].state, 'EN_TRANSITO');
  } finally {
    f.store.close();
  }
});

test('sustituir lotes después de asumir exige una preparación nueva y versionada antes del retiro', () => {
  const f = operationalFixture();
  try {
    const assignment = f.accept(f.request(f.create(), 4)),
      dispatch = f.authorize(assignment);
    const lot = f.store.read().lots.find((l) => l.reserved > 0);
    f.run(f.ngo, 'MARK_LOT', {
      id: lot.id,
      condition: 'CUARENTENA',
      reason: 'Revisión de lote aislada',
    });
    f.run(f.ngo, 'ADD_STOCK', { warehouseId: f.warehouseId, productId: 'frazada', quantity: 4 });
    f.run(f.ngo, 'RESOLVE_RESERVATION', {
      id: assignment,
      mode: 'SUBSTITUTE',
      reason: 'Sustituir productos no utilizables',
    });
    const snapshot = f.store.read(),
      user = actor(snapshot, f.ngo);
    const dashboard = projectWorkspace(
      f.store.queryScope(user),
      user,
      workspaceLocation('/ong/dashboard', user),
      'test',
    );
    assert.equal(dashboard.workspace.summary.pendingAuthorization, 1);
    assert.ok(dashboard.workspace.tasks.assignments.includes(assignment));
    assert.equal(dashboard.dispatches[0].preparationPending, true);
    f.run(f.brigade, 'VERIFY_ROUTE', {
      id: dispatch,
      available: true,
      source: 'Comprobación aislada',
      location: 'Origen',
    });
    assert.throws(
      () => f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true }),
      (e) => e.status === 409,
    );
    assert.throws(
      () => f.run(f.ngo, 'PREPARE_DELIVERY', { id: assignment, confirmed: true, version: 1 }),
      (e) => e.status === 409,
    );
    f.run(f.ngo, 'PREPARE_DELIVERY', { id: assignment, confirmed: true, version: 2 });
    f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true });
    const d = f.store.read();
    assert.equal(d.dispatches[0].brigadeId, f.brigadeId);
    assert.equal(d.dispatches[0].state, 'EN_TRANSITO');
  } finally {
    f.store.close();
  }
});

test('la interfaz usa el compromiso efectivo al aplicar el tope después de una reposición', () => {
  const f = operationalFixture();
  try {
    const request = f.request(f.create(), 4),
      assignment = f.accept(request),
      dispatch = f.authorize(assignment);
    f.store.update((d) => {
      d.caps[`${actor(d, f.ngo).entityId}:frazada`] = 4;
    });
    f.run(f.brigade, 'VERIFY_ROUTE', {
      id: dispatch,
      available: true,
      source: 'Regresión',
      location: 'Origen',
    });
    f.run(f.brigade, 'WITHDRAW', { id: dispatch, complete: true });
    f.run(f.brigade, 'ARRIVE', { id: dispatch });
    f.run(f.representative, 'RECEIVE', {
      id: dispatch,
      final: true,
      lines: [
        {
          productId: 'frazada',
          conforming: 3,
          damaged: 1,
          wrong: 0,
          missing: 0,
          reason: 'Daño comprobado',
        },
      ],
    });
    const receipt = f.store.read().receipts[0];
    f.run(f.representative, 'AUTHORIZE_REPLACEMENT', {
      id: receipt.id,
      version: receipt.version,
      reason: 'Reponer daño',
    });
    const d = f.store.read(),
      data = view(d, actor(d, f.ngo));
    assert.equal(data.assignments[0].lines[0].effectiveQuantity, 3);
    assert.equal(supportMaximum(data, request, 'frazada', f.warehouseId), 1);
    f.run(f.ngo, 'COMMIT_SUPPORT', {
      id: request,
      version: 1,
      warehouseId: f.warehouseId,
      lines: [{ productId: 'frazada', quantity: 1 }],
    });
    assert.equal(f.store.read().assignments.length, 2);
  } finally {
    f.store.close();
  }
});

test('HTTP: solicitudes elegibles, publicación y aceptación concurrente/idempotente llegan por la API real', async (t) => {
  const f = operationalFixture(),
    second = secondBrigade(f);
  const request = f.request(f.create(), 4);
  f.store.update((d) => {
    d.proposals = [];
  });
  const probe = createServer();
  await new Promise((done, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', done);
  });
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['apps/api/src/index.mjs'], {
    cwd: resolve('.'),
    env: {
      ...process.env,
      RETO21_MODE: 'operation',
      RETO21_DATA_DIR: f.directory,
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    server.kill('SIGTERM');
    f.store.close();
  });
  await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(Error('Servidor no disponible')), 12000);
    server.stdout.on('data', (b) => {
      if (String(b).includes('Prototipo local:')) {
        clearTimeout(timer);
        done();
      }
    });
    server.once('error', reject);
    server.once('exit', () => {
      clearTimeout(timer);
      reject(Error('El servidor terminó'));
    });
  });
  const login = async (username, accessType) => {
    const response = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, accessType, password: fixturePassword }),
    });
    assert.equal(response.status, 200);
    return { Cookie: response.headers.get('set-cookie').split(';')[0], Origin: base };
  };
  const action = async (headers, type, payload, key = randomUUID()) => {
    const response = await fetch(base + '/api/action', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', 'X-Request-ID': key },
      body: JSON.stringify({ type, payload }),
    });
    return { status: response.status, body: await response.json() };
  };
  const screen = async (headers, path) => {
    const response = await fetch(base + '/api/workspace?screen=' + encodeURIComponent(path), {
      headers,
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const ngo = await login('ong_f1', 'ONG'),
    brigade = await login('brigada_f1', 'BRI'),
    other = await login('segunda_brigada', 'BRI');
  assert.ok((await screen(ngo, '/ong/solicitudes')).requests.some((r) => r.id === request));
  const support = await action(ngo, 'COMMIT_SUPPORT', {
    id: request,
    version: 1,
    warehouseId: f.warehouseId,
    lines: [{ productId: 'frazada', quantity: 4 }],
  });
  assert.equal(support.status, 200);
  assert.equal(
    (await action(ngo, 'PREPARE_DELIVERY', { id: support.body.id, confirmed: true, version: 0 }))
      .status,
    200,
  );
  const available = await screen(other, '/brigada/disponibles');
  assert.equal(available.availablePickups.length, 1);
  assert.deepEqual(available.lots, []);
  const payload = { id: support.body.id, version: 1, capacityConfirmed: true },
    keys = [randomUUID(), randomUUID()];
  const results = await Promise.all([
    action(brigade, 'CLAIM_DELIVERY', payload, keys[0]),
    action(other, 'CLAIM_DELIVERY', payload, keys[1]),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const winner = results.findIndex((r) => r.status === 200),
    headers = winner ? other : brigade;
  assert.deepEqual(await action(headers, 'CLAIM_DELIVERY', payload, keys[winner]), results[winner]);
  assert.equal(f.store.read().dispatches.length, 1);
  assert.equal(f.store.read().lots[0].physical, 100);
  assert.equal((await screen(brigade, '/brigada/disponibles')).availablePickups.length, 0);
  assert.equal((await screen(other, '/brigada/disponibles')).availablePickups.length, 0);
  assert.equal(f.store.read().dispatches[0].acceptedBy, winner ? second : f.brigade);
});
